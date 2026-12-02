import type { RouteConfig } from '../route'

let yamlPromise: Promise<typeof import('yaml')> | undefined

export type MdxRouteConfig<T = unknown> = Pick<
  RouteConfig<T>,
  'info' | 'matchFilters' | 'inherit' | 'draft' | 'metadata'
>

export interface MdxFrontmatterBlock {
  kind: string
  value: string
}

// Mirrors Satteri's frontmatter detection so route-only extraction and full
// compilation agree: an optional leading BOM, an opening fence that may end
// in spaces/tabs, a closing fence that may end in spaces only (YAML also
// accepts the `...` document-end marker), and LF, CRLF or CR line endings.
const REG_YAML_FRONTMATTER =
  /^\uFEFF?---[ \t]*(?:\r\n?|\n)(?:([\s\S]*?)(?:\r\n?|\n))?(?:---|\.\.\.) *(?:\r\n?|\n|$)/
const REG_TOML_FRONTMATTER =
  /^\uFEFF?\+\+\+[ \t]*(?:\r\n?|\n)(?:([\s\S]*?)(?:\r\n?|\n))?\+\+\+ *(?:\r\n?|\n|$)/

/** Extracts a leading YAML or TOML frontmatter block from raw Markdown/MDX source. */
export function extractMdxFrontmatterBlock(source: string): MdxFrontmatterBlock | null {
  const yamlMatch = REG_YAML_FRONTMATTER.exec(source)
  if (yamlMatch) {
    return { kind: 'yaml', value: yamlMatch[1] ?? '' }
  }
  const tomlMatch = REG_TOML_FRONTMATTER.exec(source)
  if (tomlMatch) {
    return { kind: 'toml', value: tomlMatch[1] ?? '' }
  }
  return null
}

export interface ParsedMdxFrontmatter<T = unknown> {
  data: Record<string, unknown>
  routeConfig: MdxRouteConfig<T>
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

async function getYaml(): Promise<typeof import('yaml')> {
  try {
    return await (yamlPromise ??= import('yaml'))
  } catch (error) {
    // Do not cache the failure: a later call retries after `yaml` is installed.
    yamlPromise = undefined
    throw new Error(
      '[solid-file-router] YAML frontmatter requires the optional `yaml` package. Install it with `pnpm add -D yaml`.',
      { cause: error },
    )
  }
}

function parseMatchFilters(value: unknown): NonNullable<RouteConfig['matchFilters']> | undefined {
  if (value === undefined || value === null) {
    return undefined
  }
  if (!isRecord(value)) {
    throw new Error('[solid-file-router] frontmatter.matchFilters must be an object')
  }

  const filters: Record<string, RegExp | ReadonlyArray<string>> = {}
  for (const [key, filter] of Object.entries(value)) {
    if (typeof filter === 'string') {
      const literal = filter.match(/^\/(.*)\/([dgimsuvy]*)$/s)
      try {
        filters[key] = new RegExp(literal?.[1] ?? filter, literal?.[2] ?? '')
      } catch (error) {
        throw new Error(`[solid-file-router] Invalid matchFilters.${key} regular expression`, {
          cause: error,
        })
      }
      continue
    }
    if (Array.isArray(filter) && filter.every((item) => typeof item === 'string')) {
      filters[key] = filter
      continue
    }
    throw new Error(
      `[solid-file-router] frontmatter.matchFilters.${key} must be a string or string array`,
    )
  }
  return filters
}

export function normalizeMdxRouteConfig<T = unknown>(
  data: Record<string, unknown>,
): MdxRouteConfig<T> {
  const { inherit, draft } = data
  if (inherit !== undefined && inherit !== null && typeof inherit !== 'boolean') {
    if (!isRecord(inherit)) {
      throw new Error('[solid-file-router] frontmatter.inherit must be a boolean or object')
    }
    for (const key of ['loading', 'error'] as const) {
      if (key in inherit && typeof inherit[key] !== 'boolean') {
        throw new Error(`[solid-file-router] frontmatter.inherit.${key} must be a boolean`)
      }
    }
  }
  if (draft !== undefined && draft !== null && typeof draft !== 'boolean') {
    throw new TypeError('[solid-file-router] frontmatter.draft must be a boolean')
  }
  return {
    info: data.info as MdxRouteConfig<T>['info'],
    matchFilters: parseMatchFilters(data.matchFilters),
    inherit: inherit as MdxRouteConfig['inherit'],
    draft: draft as boolean | undefined,
    metadata: data.metadata as MdxRouteConfig<T>['metadata'],
  }
}

export async function parseMdxFrontmatter<T = unknown>(
  block?: MdxFrontmatterBlock | null,
): Promise<ParsedMdxFrontmatter<T>> {
  if (!block) {
    const data = {}
    return { data, routeConfig: normalizeMdxRouteConfig<T>(data) }
  }
  if (block.kind.toLowerCase() === 'toml') {
    throw new Error('[solid-file-router] TOML frontmatter is not supported for Markdown routes')
  }
  if (block.kind.toLowerCase() !== 'yaml') {
    throw new Error('[solid-file-router] Only YAML frontmatter is supported for Markdown routes')
  }

  // Resolve the optional peer outside the parse `try` so a missing `yaml`
  // package surfaces its install hint instead of a generic parse failure.
  const yaml = await getYaml()
  let data: unknown
  try {
    data = yaml.parse(block.value)
  } catch (error) {
    throw new Error('[solid-file-router] Failed to parse YAML frontmatter', { cause: error })
  }
  if (data === undefined || data === null) {
    data = {}
  }
  if (!isRecord(data)) {
    throw new Error('[solid-file-router] YAML frontmatter must contain an object')
  }

  return { data, routeConfig: normalizeMdxRouteConfig<T>(data) }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) {
    return false
  }
  const proto: unknown = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

function describeValue(value: unknown): string {
  if (typeof value !== 'object' || value === null) {
    return typeof value
  }
  const name = (value as { constructor?: { name?: unknown } }).constructor?.name
  return typeof name === 'string' && name ? name : 'object'
}

function joinPath(path: string, key: string): string {
  return /^[A-Za-z_$][\w$]*$/.test(key)
    ? path
      ? `${path}.${key}`
      : key
    : `${path}[${JSON.stringify(key)}]`
}

function unsupported(path: string, reason: string): TypeError {
  return new TypeError(
    `[solid-file-router] Cannot serialize ${path || 'value'}: ${reason}. MDX frontmatter and ` +
      'route config may only contain plain objects, arrays, strings, finite numbers, ' +
      'booleans, null, Date and RegExp values.',
  )
}

function serializeValue(value: unknown, path: string): string {
  if (value === undefined) {
    return 'undefined'
  }
  if (value === null || typeof value === 'string' || typeof value === 'boolean') {
    return JSON.stringify(value)
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw unsupported(path, `non-finite number ${String(value)}`)
    }
    return Object.is(value, -0) ? '-0' : JSON.stringify(value)
  }
  if (value instanceof RegExp) {
    return `new RegExp(${JSON.stringify(value.source)}, ${JSON.stringify(value.flags)})`
  }
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      throw unsupported(path, 'invalid Date')
    }
    return `new Date(${JSON.stringify(value.toISOString())})`
  }
  if (Array.isArray(value)) {
    return `[${Array.from(value, (item, index) => serializeValue(item, `${path}[${index}]`)).join(', ')}]`
  }
  if (isPlainObject(value)) {
    const fields: Array<string> = []
    for (const [key, item] of Object.entries(value)) {
      if (item === undefined) {
        continue
      }
      // A literal `"__proto__": x` key sets the prototype instead of
      // defining an own property; the computed form keeps it an own key.
      const name = key === '__proto__' ? '["__proto__"]' : JSON.stringify(key)
      fields.push(`${name}: ${serializeValue(item, joinPath(path, key))}`)
    }
    return `{ ${fields.join(', ')} }`
  }
  throw unsupported(path, `unsupported ${describeValue(value)} value`)
}

/**
 * Serializes frontmatter/route data into a JavaScript expression. `path`
 * names the root value in error messages (e.g. `'frontmatter'`).
 */
export function serializeJavaScriptValue(value: unknown, path = ''): string {
  return serializeValue(value, path)
}
