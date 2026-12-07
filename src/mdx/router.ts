import { pathToFileURL } from 'node:url'

import MagicString from 'magic-string'
import type {
  Data,
  HastPluginDefinition,
  MdastPluginInstance,
  MdxCompileOptions,
  MdxToJsResult,
} from 'satteri'
import { parseSync } from 'vite'

import type { Promisable } from '../const'

import {
  extractMdxFrontmatterBlock,
  parseMdxFrontmatter,
  serializeJavaScriptValue,
} from './frontmatter'
import type { MdxFrontmatterBlock, MdxRouteConfig } from './frontmatter'

export interface MdxHeading {
  /** Heading depth from 1 (`h1`) to 6 (`h6`). */
  depth: number
  /** Plain text content of the heading. */
  text: string
  /** Deduplicated anchor slug for the heading. */
  slug: string
}

export interface MdxHeadingsOptions {
  /**
   * Minimum heading depth to include in `document.headings`.
   * @default 1
   */
  minDepth?: number
  /**
   * Maximum heading depth to include in `document.headings`.
   * @default 6
   */
  maxDepth?: number
  /**
   * Custom slug generator for heading text. Duplicate slugs are automatically
   * disambiguated with `-2`, `-3`, ...
   */
  slugify?: (text: string) => string
  /**
   * Whether to inject `id` attributes onto heading elements during full MDX
   * compilation (h1–h6, preserving any existing `id`).
   * @default true
   */
  injectIds?: boolean
}

export interface MdxJsxOptions {
  /**
   * Intrinsic HTML tags kept on `_components.<tag>` so `useMDXComponents()`
   * (from your `mdx-components` module) or `props.components` can override them.
   * All other static intrinsic tags are flattened to native JSX elements for
   * Solid's compiler.
   */
  overrides?: ReadonlyArray<string>
}

export interface MdxRouteInput {
  /** Original Markdown or MDX source. */
  source: string
  /** Parsed YAML frontmatter values. */
  frontmatter: Record<string, unknown>
  /** Native route configuration parsed from frontmatter. */
  routeConfig: MdxRouteConfig
  /** Extracted Markdown headings when `mdx.headings` is enabled. */
  headings?: Array<MdxHeading>
}

export interface MdxRouteDocument extends MdxRouteInput {
  /** Compiled module body without generated exports. */
  code: string
  /** Default compiled content component name. */
  component: string
  /** Satteri document data collected by MDX plugins. */
  data: Data
}

export interface MdxLoadContext<TData = unknown> {
  /** Route-file path relative to the pages dir (extension stripped). */
  path: string
  /** Normalized route URL path (group segments stripped, e.g. `/guide/intro` or `/`). */
  routePath?: string
  /** Absolute source path. */
  sourcePath: string
  /** Provider-specific data (route providers only). */
  data?: TData
}

export interface MdxLoadExtension {
  /**
   * Extra import statements prepended to the generated component module
   * (for example, to import layout wrappers or virtual data modules used in `mdxContent` or `wrapperExprProps`).
   */
  imports?: ReadonlyArray<string>
  /** Extra route configuration merged on top of frontmatter and `extendRoute` config. */
  routeConfig?: Partial<MdxRouteConfig>
  /** Static props serialized via `serializeJavaScriptValue` and injected into the wrapper. */
  wrapperProps?: Record<string, unknown>
  /** Raw JS expressions (e.g. identifiers from `imports`) injected as prop values into the wrapper. */
  wrapperExprProps?: Record<string, string>
  /**
   * Low-level escape hatch: JSX expression rendered by the generated route component.
   * Can reference `props`, `MDXContent`, and `components`. Takes precedence over `wrapperProps` / auto-wrapping.
   */
  mdxContent?: string
}

export interface MdxOptions<TData = unknown> extends Omit<MdxCompileOptions, 'jsx'> {
  /**
   * Module path or specifier exporting `useMDXComponents()` for static MDX
   * component overrides (resolved relative to the Vite root when it is a
   * relative path).
   *
   * When omitted, the Vite plugin automatically discovers
   * `src/mdx-components.{tsx,ts,jsx,js}` or `mdx-components.{tsx,ts,jsx,js}`
   * under the Vite root. If no file is found, MDX compiles without a provider
   * import and uses `props.components` only.
   */
  components?: string
  /**
   * Emit JSX syntax for `@solidjs/vite-plugin` instead of `jsx()` runtime
   * calls, flattening static intrinsic tags (`<_components.p>` -> `<p>`) and
   * stripping them from `Object.assign(...)` so Solid's compiler can optimize
   * them directly.
   *
   * Requires `.md`/`.mdx` in `@solidjs/vite-plugin`'s `extensions`.
   * @default false
   */
  jsx?: boolean | MdxJsxOptions
  /**
   * Extract Markdown headings into `document.headings` for both `extendRoute`
   * and `extendLoad`, and inject matching `id` attributes onto heading elements
   * during full compilation.
   */
  headings?: boolean | MdxHeadingsOptions
  /**
   * Automatically inject `frontmatter`, `headings`, `routePath`, and `path`
   * (plus `extendLoad` `wrapperProps`/`wrapperExprProps`) into `MDXContent`
   * when a static `mdx-components` module or wrapper props are present.
   * @default true
   */
  wrapper?: boolean
  /** Extends the generated route module without taking over MDX compilation. */
  extendLoad?: (
    document: Readonly<MdxRouteDocument>,
    context: Readonly<MdxLoadContext<TData>>,
  ) => Promisable<MdxLoadExtension | undefined>
  /**
   * Lightweight route-metadata hook used when resolving `$$route` (and
   * inlining MDX route configs into `virtual:routes`). When provided — or when
   * `extendLoad` is omitted — `$$route` skips full MDX compilation
   * (`satteri.mdxToJs`) and runs frontmatter parsing + `extendRoute` only.
   */
  extendRoute?: (
    document: Readonly<MdxRouteInput>,
    context: Readonly<MdxLoadContext<TData>>,
  ) => Promisable<Partial<MdxRouteConfig> | undefined>
}

/** Route configuration read from a native Markdown/MDX document's frontmatter. */
export type { MdxRouteConfig } from './frontmatter'

const REG_MDX_DEFAULT_EXPORT = /\n?export default MDXContent;\s*/
const REG_FRONTMATTER_EXPORT = /\bexport\s+(?:const|let|var|function|class)\s+frontmatter\b/
const REG_HEADINGS_EXPORT = /\bexport\s+(?:const|let|var|function|class)\s+headings\b/
const REG_JS_IDENTIFIER = /^[A-Za-z_$][\w$]*$/
const REG_JSX_ATTR_NAME = /^[A-Za-z_$][\w$-]*$/
const HEADING_TAGS = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'] as const
let satteriPromise: Promise<typeof import('satteri')> | undefined

interface CompiledMdxDocument extends Omit<MdxToJsResult, 'frontmatter'> {
  frontmatter: Record<string, unknown>
  routeConfig: MdxRouteConfig
  headings?: Array<MdxHeading>
  providerImportSource?: string
}

interface ResolvedHeadingsConfig {
  minDepth: number
  maxDepth: number
  slugify: (text: string) => string
  injectIds: boolean
}

interface AstNode {
  type: string
  start: number
  end: number
  name?: string | AstNode
  value?: unknown
  id?: AstNode | null
  init?: AstNode | null
  callee?: AstNode | null
  arguments?: Array<AstNode>
  object?: AstNode | null
  property?: AstNode | null
  key?: AstNode | null
  computed?: boolean
  properties?: Array<AstNode>
  [key: string]: unknown
}

function isAstNode(value: unknown): value is AstNode {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { type?: unknown }).type === 'string'
  )
}

function walkAst(node: AstNode, visit: (node: AstNode) => void): void {
  visit(node)
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) {
      for (const item of value) {
        if (isAstNode(item)) {
          walkAst(item, visit)
        }
      }
    } else if (isAstNode(value)) {
      walkAst(value, visit)
    }
  }
}

function getStaticPropertyKey(node: AstNode): string | undefined {
  if (node.computed || !node.key) {
    return undefined
  }
  if (node.key.type === 'Identifier' && typeof node.key.name === 'string') {
    return node.key.name
  }
  if (node.key.type === 'Literal' && typeof node.key.value === 'string') {
    return node.key.value
  }
  return undefined
}

function isObjectAssignCall(node: AstNode): boolean {
  return (
    node.type === 'CallExpression' &&
    node.callee?.type === 'MemberExpression' &&
    node.callee.object?.type === 'Identifier' &&
    node.callee.object.name === 'Object' &&
    node.callee.property?.type === 'Identifier' &&
    node.callee.property.name === 'assign'
  )
}

/**
 * Strips static intrinsic tag defaults from `_components = Object.assign({ ... }, ...)`
 * and rewrites `<_components.tag>` / `</_components.tag>` to `<tag>` / `</tag>`
 * unless the tag is listed in `overrides`.
 */
function flattenStaticMdxJsx(
  code: string,
  sourcePath: string,
  overrides?: ReadonlyArray<string>,
): string {
  const parsed = parseSync(sourcePath, code, { lang: 'jsx', sourceType: 'module' })
  const error = parsed.errors[0]
  if (error) {
    throw new SyntaxError(`Failed to parse ${sourcePath}:\n${error.message || String(error)}`)
  }
  const program = parsed.program as unknown as AstNode
  const overrideSet = new Set(overrides ?? [])
  const flattenedTags = new Map<string, string>()
  const ms = new MagicString(code)
  let needsResolver = false
  let resolveHelperName: string | undefined

  walkAst(program, (node) => {
    if (
      node.type !== 'VariableDeclarator' ||
      node.id?.type !== 'Identifier' ||
      node.id.name !== '_components' ||
      !node.init
    ) {
      return
    }

    const staticObject = isObjectAssignCall(node.init)
      ? node.init.arguments?.[0]?.type === 'ObjectExpression'
        ? node.init.arguments[0]
        : undefined
      : node.init.type === 'ObjectExpression'
        ? node.init
        : undefined

    if (!staticObject) {
      return
    }

    const keptParts: Array<string> = []
    let removedAny = false
    let keptOverrideTag = false

    for (const prop of staticObject.properties ?? []) {
      if (
        prop.type === 'Property' &&
        isAstNode(prop.value) &&
        prop.value.type === 'Literal' &&
        typeof prop.value.value === 'string'
      ) {
        const key = getStaticPropertyKey(prop)
        if (key !== undefined) {
          if (overrideSet.has(key)) {
            keptOverrideTag = true
            keptParts.push(code.slice(prop.start, prop.end))
          } else {
            flattenedTags.set(key, prop.value.value)
            removedAny = true
          }
          continue
        }
      }
      keptParts.push(code.slice(prop.start, prop.end))
    }

    if (removedAny) {
      ms.overwrite(
        staticObject.start,
        staticObject.end,
        keptParts.length > 0 ? `{ ${keptParts.join(', ')} }` : '{}',
      )
    }

    if (keptOverrideTag) {
      needsResolver = true
      resolveHelperName ??= getUniqueName(code, '__sfr_resolve_components')
      ms.prependLeft(node.init.start, `${resolveHelperName}(`)
      ms.appendRight(node.init.end, ')')
    }
  })

  if (flattenedTags.size > 0) {
    walkAst(program, (node) => {
      if (node.type !== 'JSXOpeningElement' && node.type !== 'JSXClosingElement') {
        return
      }
      const jsxName = node.name
      if (
        !isAstNode(jsxName) ||
        jsxName.type !== 'JSXMemberExpression' ||
        jsxName.object?.type !== 'JSXIdentifier' ||
        jsxName.object.name !== '_components' ||
        jsxName.property?.type !== 'JSXIdentifier' ||
        typeof jsxName.property.name !== 'string'
      ) {
        return
      }
      const tag = flattenedTags.get(jsxName.property.name)
      if (tag !== undefined) {
        ms.overwrite(jsxName.start, jsxName.end, tag)
      }
    })
  }

  if (needsResolver && resolveHelperName) {
    ms.prepend(
      `import { resolveMdxComponents as ${resolveHelperName} } from 'solid-file-router/mdx'\n`,
    )
  }

  return ms.hasChanged() ? ms.toString() : code
}

function defaultSlugify(value: string): string {
  const slug = value
    .replaceAll(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replaceAll(/([A-Z])([A-Z][a-z])/g, '$1-$2')
    .replaceAll(/[^a-zA-Z0-9]+/g, '-')
    .replaceAll(/^-+|-+$/g, '')
    .toLowerCase()
  return slug || 'section'
}

function resolveHeadingsConfig(option: MdxOptions['headings']): ResolvedHeadingsConfig | undefined {
  if (!option) {
    return undefined
  }
  const config = option === true ? {} : option
  return {
    minDepth: config.minDepth ?? 1,
    maxDepth: config.maxDepth ?? 6,
    slugify: config.slugify ?? defaultSlugify,
    injectIds: config.injectIds ?? true,
  }
}

function createHeadingSlugger(slugify: (text: string) => string): (text: string) => string {
  const counts = new Map<string, number>()
  return (text: string): string => {
    const base = slugify(text) || 'section'
    const next = (counts.get(base) ?? 0) + 1
    counts.set(base, next)
    return next === 1 ? base : `${base}-${next}`
  }
}

function getUniqueName(code: string, baseName: string): string {
  let name = baseName
  let suffix = 0

  while (new RegExp(`\\b${name}\\b`).test(code)) {
    name = `${baseName}_${++suffix}`
  }

  return name
}

async function getSatteri(): Promise<typeof import('satteri')> {
  try {
    return await (satteriPromise ??= import('satteri'))
  } catch (error) {
    throw new Error(
      '[solid-file-router] MDX support requires the optional `satteri` package. Install it with `pnpm add -D satteri`.',
      { cause: error },
    )
  }
}

function getExplicitHeadingId(node: unknown): string | undefined {
  const id = (node as { data?: { hProperties?: { id?: unknown } } }).data?.hProperties?.id
  return typeof id === 'string' && id ? id : undefined
}

async function extractMdxHeadings(
  source: string,
  features: MdxCompileOptions['features'],
  config: ResolvedHeadingsConfig,
): Promise<Array<MdxHeading>> {
  const { createMdxMdastHandle, dropHandle, resolveMdastSubscriptions, visitMdastHandle } =
    await getSatteri()
  const headings: Array<MdxHeading> = []
  const nextSlug = createHeadingSlugger(config.slugify)
  const handle = createMdxMdastHandle(source, features, false)

  try {
    const plugin: MdastPluginInstance = {
      heading(node, ctx) {
        const text = ctx.textContent(node).trim()
        // Mirror the full-compile hast plugin: an explicit id (e.g. Satteri's
        // `# Title {#id}` attributes) wins, but the slugger always advances
        // so duplicate counters agree between both paths.
        const generatedSlug = nextSlug(text)
        const slug = getExplicitHeadingId(node) ?? generatedSlug
        if (node.depth >= config.minDepth && node.depth <= config.maxDepth && text) {
          headings.push({ depth: node.depth, text, slug })
        }
      },
    }
    const subscriptions = resolveMdastSubscriptions(plugin)
    await visitMdastHandle(handle, plugin, subscriptions, source, undefined, undefined, 'mdx')
  } finally {
    dropHandle(handle)
  }

  return headings
}

async function compileMdxDocument<TData>(
  source: string,
  sourcePath: string,
  options: MdxOptions<TData> = {},
): Promise<CompiledMdxDocument> {
  const {
    components: componentsOption,
    extendLoad: _extendLoad,
    extendRoute: _extendRoute,
    headings: headingsOption,
    jsx: jsxOption,
    wrapper: _wrapper,
    ...compileOptions
  } = options
  if (compileOptions.outputFormat && compileOptions.outputFormat !== 'program') {
    throw new Error('[solid-file-router] MDX routes require Satteri outputFormat="program"')
  }
  const { defineHastPlugin, mdxToJs } = await getSatteri()
  const emitJsx = Boolean(jsxOption)
  const jsxOverrides = typeof jsxOption === 'object' ? jsxOption.overrides : undefined
  const headingsConfig = resolveHeadingsConfig(headingsOption)
  const collectedHeadings: Array<MdxHeading> | undefined = headingsConfig ? [] : undefined
  const builtInHastPlugins: Array<() => HastPluginDefinition> = []

  if (headingsConfig && collectedHeadings) {
    builtInHastPlugins.push(() => {
      const nextSlug = createHeadingSlugger(headingsConfig.slugify)
      return defineHastPlugin({
        name: 'solid-file-router:headings',
        element: {
          filter: [...HEADING_TAGS],
          visit(node, ctx) {
            const depth = Number.parseInt(node.tagName.slice(1), 10)
            const text = ctx.textContent(node).trim()
            const existingId =
              typeof node.properties?.id === 'string' && node.properties.id
                ? node.properties.id
                : undefined
            // Always advance the slugger so duplicate counters stay in step
            // with `extractMdxHeadings` (route-only extraction cannot see ids
            // set by plugins and slugs every heading).
            const generatedSlug = nextSlug(text)
            const slug = existingId ?? generatedSlug
            if (depth >= headingsConfig.minDepth && depth <= headingsConfig.maxDepth && text) {
              collectedHeadings.push({ depth, text, slug })
            }
            if (headingsConfig.injectIds && !existingId) {
              return {
                ...node,
                properties: {
                  ...node.properties,
                  id: slug,
                },
              }
            }
          },
        },
      })
    })
  }

  const hastPlugins =
    builtInHastPlugins.length > 0
      ? [...builtInHastPlugins, ...(compileOptions.hastPlugins ?? [])]
      : compileOptions.hastPlugins

  const providerImportSource = compileOptions.providerImportSource ?? componentsOption

  const result = await mdxToJs(source, {
    // By default emit runtime calls through our `dynamic()`-backed jsx-runtime
    // so MDX works without extra compiler setup; when `jsx` is enabled, emit
    // native JSX for Solid's compiler and flatten static `_components.<tag>` tags.
    jsx: emitJsx,
    ...(emitJsx ? {} : { jsxImportSource: 'solid-file-router/mdx' }),
    ...(providerImportSource ? { providerImportSource } : {}),
    elementAttributeNameCase: 'html',
    stylePropertyNameCase: 'css',
    fileURL: pathToFileURL(sourcePath),
    data: {},
    ...compileOptions,
    ...(hastPlugins ? { hastPlugins } : {}),
  } as const)
  const parsed = await parseMdxFrontmatter(
    (result.frontmatter as MdxFrontmatterBlock | null | undefined) ?? null,
  )
  const code = emitJsx ? flattenStaticMdxJsx(result.code, sourcePath, jsxOverrides) : result.code
  return {
    ...result,
    code,
    frontmatter: parsed.data,
    routeConfig: parsed.routeConfig,
    ...(providerImportSource ? { providerImportSource } : {}),
    ...(collectedHeadings ? { headings: collectedHeadings } : {}),
  }
}

export interface MdxModuleResult {
  code: string
  frontmatter: Record<string, unknown>
  routeConfig: MdxRouteConfig
  data: Data
}

export interface CompiledMdxRouteData {
  document: MdxRouteDocument
  extension: MdxLoadExtension | undefined
  frontmatter: Record<string, unknown>
  routeConfig: MdxRouteConfig
  data: Data
  context?: MdxLoadContext<unknown>
  jsx?: boolean
  wrapper?: boolean
  providerImportSource?: string
}

interface WrapperPropEntry {
  key: string
  expr: string
  shorthand?: boolean
}

function formatObjectPropKey(key: string): string {
  if (key === '__proto__') {
    return '["__proto__"]'
  }
  return REG_JS_IDENTIFIER.test(key) ? key : JSON.stringify(key)
}

/**
 * Compiles a Markdown/MDX document and runs `extendRoute` (if present) followed
 * by `extendLoad` once, returning the shared intermediate representation used
 * for both component and `$$route` modules.
 */
export async function compileMdxRouteDocument<TData>(
  source: string,
  sourcePath: string,
  options: MdxOptions<TData> = {},
  context?: MdxLoadContext<TData>,
): Promise<CompiledMdxRouteData> {
  const result = await compileMdxDocument(source, sourcePath, options)
  const resolvedContext = context ?? { path: sourcePath, sourcePath }
  const routeInput: MdxRouteInput = {
    source,
    frontmatter: result.frontmatter,
    routeConfig: result.routeConfig,
    ...(result.headings ? { headings: result.headings } : {}),
  }
  const baseRouteConfig: MdxRouteConfig = options.extendRoute
    ? { ...result.routeConfig, ...(await options.extendRoute(routeInput, resolvedContext)) }
    : result.routeConfig
  const document: MdxRouteDocument = {
    source,
    code: result.code.replace(REG_MDX_DEFAULT_EXPORT, ''),
    component: 'MDXContent',
    frontmatter: result.frontmatter,
    routeConfig: baseRouteConfig,
    data: result.data,
    ...(result.headings ? { headings: result.headings } : {}),
  }
  const extension = await options.extendLoad?.(document, resolvedContext)
  return {
    document,
    extension,
    frontmatter: result.frontmatter,
    routeConfig: { ...baseRouteConfig, ...extension?.routeConfig },
    data: result.data,
    context: resolvedContext,
    jsx: Boolean(options.jsx),
    wrapper: options.wrapper !== false,
    ...(result.providerImportSource ? { providerImportSource: result.providerImportSource } : {}),
  }
}

/** Renders the full route component module from a precompiled MDX route document. */
export function renderMdxComponentModule(compiled: CompiledMdxRouteData): MdxModuleResult {
  const {
    document,
    extension,
    frontmatter,
    routeConfig,
    data,
    context,
    jsx: emitJsx = false,
    wrapper = true,
    providerImportSource,
  } = compiled
  const extraImports = (extension?.imports ?? [])
    .map((statement) => statement.trim())
    .filter(Boolean)
  const wrapperPropsEntries = Object.entries(extension?.wrapperProps ?? {}).filter(
    ([, value]) => value !== undefined,
  )
  const wrapperExprPropsEntries = Object.entries(extension?.wrapperExprProps ?? {}).filter(
    ([, value]) => value.trim() !== '',
  )
  const hasWrapperProps = wrapperPropsEntries.length > 0 || wrapperExprPropsEntries.length > 0

  let moduleCode = document.code
  let component = document.component
  if (extension?.mdxContent?.trim()) {
    // Generated identifiers must not collide with anything in the final module:
    // compiled MDX, the `mdxContent` expression, or the extra imports.
    const reservedSource = [moduleCode, extension.mdxContent, ...extraImports].join('\n')
    const contentName = getUniqueName(reservedSource, '__sfr_mdx_content')
    const usesComponents = /\bcomponents\b/.test(extension.mdxContent)
    const providerImports: Array<string> = []
    const bodyLines: Array<string> = []
    if (usesComponents) {
      if (providerImportSource) {
        const runtimeName = getUniqueName(reservedSource, '__sfr_mdx_components')
        providerImports.push(
          `import { useMDXComponents as ${runtimeName} } from ${JSON.stringify(providerImportSource)}`,
        )
        bodyLines.push(`  const components = ${runtimeName}()`)
      } else {
        bodyLines.push('  const components = {}')
      }
    }
    const imports = [...providerImports, ...extraImports]
    moduleCode = [
      ...(imports.length > 0 ? [...imports, ''] : []),
      moduleCode,
      '',
      `const ${contentName} = (props) => {`,
      ...bodyLines,
      `  return ${extension.mdxContent}`,
      '}',
    ].join('\n')
    component = contentName
  } else if (wrapper && (providerImportSource || hasWrapperProps)) {
    // Satteri's compiled `MDXContent` already renders `_components.wrapper`
    // (`MDXLayout`) internally and forwards all props to it. Pass the injected
    // metadata and wrapper props directly to `MDXContent` to avoid double-wrapping.
    const reservedSource = [
      moduleCode,
      ...extraImports,
      ...wrapperExprPropsEntries.map(([, expr]) => expr),
    ].join('\n')
    const contentName = getUniqueName(reservedSource, '__sfr_mdx_content')

    const propMap = new Map<string, WrapperPropEntry>()
    propMap.set('frontmatter', { key: 'frontmatter', expr: 'frontmatter', shorthand: true })
    propMap.set('headings', { key: 'headings', expr: 'headings', shorthand: true })
    if (context?.routePath !== undefined) {
      propMap.set('routePath', { key: 'routePath', expr: JSON.stringify(context.routePath) })
    }
    if (context?.path !== undefined) {
      propMap.set('path', { key: 'path', expr: JSON.stringify(context.path) })
    }
    for (const [key, value] of wrapperPropsEntries) {
      propMap.set(key, {
        key,
        expr: serializeJavaScriptValue(value, `wrapperProps.${key}`),
      })
    }
    for (const [key, expr] of wrapperExprPropsEntries) {
      propMap.set(key, { key, expr: expr.trim() })
    }

    if (emitJsx) {
      const jsxAttrs: Array<string> = []
      for (const entry of propMap.values()) {
        if (entry.key !== '__proto__' && REG_JSX_ATTR_NAME.test(entry.key)) {
          jsxAttrs.push(`${entry.key}={${entry.expr}}`)
        } else {
          jsxAttrs.push(`{...{ ${formatObjectPropKey(entry.key)}: ${entry.expr} }}`)
        }
      }
      jsxAttrs.push('{...props}')
      moduleCode = [
        ...(extraImports.length > 0 ? [...extraImports, ''] : []),
        moduleCode,
        '',
        `const ${contentName} = (props) => <${component} ${jsxAttrs.join(' ')} />`,
      ].join('\n')
    } else {
      const jsxName = getUniqueName(reservedSource, '__sfr_mdx_jsx')
      const objectProps = [...propMap.values()]
        .map((entry) =>
          entry.shorthand ? entry.key : `${formatObjectPropKey(entry.key)}: ${entry.expr}`,
        )
        .join(', ')
      const imports = [`import { jsx as ${jsxName} } from 'solid-file-router/mdx'`, ...extraImports]
      moduleCode = [
        ...imports,
        '',
        moduleCode,
        '',
        `const ${contentName} = (props) => ${jsxName}(${component}, Object.assign({ ${objectProps} }, props))`,
      ].join('\n')
    }
    component = contentName
  } else if (extraImports.length > 0) {
    moduleCode = [...extraImports, '', moduleCode].join('\n')
  }

  const exports = [
    `export const route = ${serializeJavaScriptValue(routeConfig, 'route')}`,
    ...(REG_FRONTMATTER_EXPORT.test(moduleCode)
      ? []
      : [`export const frontmatter = ${serializeJavaScriptValue(frontmatter, 'frontmatter')}`]),
    ...(REG_HEADINGS_EXPORT.test(moduleCode)
      ? []
      : [
          `export const headings = ${serializeJavaScriptValue(document.headings ?? [], 'headings')}`,
        ]),
    `export default ${component}`,
  ]

  const code = [moduleCode, '', ...exports, ''].join('\n')

  return { code, frontmatter, routeConfig, data }
}

export interface ExtractedMdxRouteData {
  frontmatter: Record<string, unknown>
  routeConfig: MdxRouteConfig
}

/**
 * Extracts frontmatter and runs `extendRoute` without running full Satteri
 * `mdxToJs` compilation, keeping `$$route` resolution fast during startup.
 */
export async function extractMdxRouteData<TData>(
  source: string,
  sourcePath: string,
  options: MdxOptions<TData> = {},
  context?: MdxLoadContext<TData>,
): Promise<ExtractedMdxRouteData> {
  const parsed = await parseMdxFrontmatter(extractMdxFrontmatterBlock(source))
  const headingsConfig = resolveHeadingsConfig(options.headings)
  const headings = headingsConfig
    ? await extractMdxHeadings(source, options.features, headingsConfig)
    : undefined
  const routeOverride = await options.extendRoute?.(
    {
      source,
      frontmatter: parsed.data,
      routeConfig: parsed.routeConfig,
      ...(headings ? { headings } : {}),
    },
    context ?? { path: sourcePath, sourcePath },
  )
  return {
    frontmatter: parsed.data,
    routeConfig: { ...parsed.routeConfig, ...routeOverride },
  }
}

/** Renders only the route-facing exports from extracted or compiled MDX route data. */
export function renderMdxRouteModule(
  compiled: Pick<CompiledMdxRouteData, 'frontmatter' | 'routeConfig'> & { data?: Data },
): MdxModuleResult {
  const { frontmatter, routeConfig, data = {} } = compiled
  const code = [
    `export const route = ${serializeJavaScriptValue(routeConfig, 'route')}`,
    `export const frontmatter = ${serializeJavaScriptValue(frontmatter, 'frontmatter')}`,
    '',
  ].join('\n')
  return { code, frontmatter, routeConfig, data }
}

/**
 * Compiles a Markdown/MDX document into the route-module shape:
 * `export const route` + `export const frontmatter` + default component.
 */
export async function compileMdx<TData = unknown>(
  source: string,
  sourcePath: string,
  options: MdxOptions<TData> = {},
  context?: MdxLoadContext<TData>,
): Promise<MdxModuleResult> {
  return renderMdxComponentModule(
    await compileMdxRouteDocument(source, sourcePath, options, context),
  )
}

/**
 * Compiles only the route-facing exports of a Markdown/MDX document —
 * used for the `$$route` virtual module so the manifest never eagerly
 * bundles the compiled component.
 */
export async function compileMdxRouteModule<TData = unknown>(
  source: string,
  sourcePath: string,
  options: MdxOptions<TData> = {},
  context?: MdxLoadContext<TData>,
): Promise<MdxModuleResult> {
  if (options.extendRoute || !options.extendLoad) {
    return renderMdxRouteModule(await extractMdxRouteData(source, sourcePath, options, context))
  }
  return renderMdxRouteModule(await compileMdxRouteDocument(source, sourcePath, options, context))
}
