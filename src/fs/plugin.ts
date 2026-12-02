import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'

import type { PluginOption } from 'vite'

import { PageFileSystemRouter } from './convention'
import { normalizePath } from './router'
import type { BaseFileSystemRouter } from './router'
import { buildRouteTree, stripRouteGroups } from './tree'
import { sanitizeChunkFileName, toPickId, treeShake } from './tree-shake'
import type {
  EagerRouteMatcher,
  FileRoutesOptions,
  ModuleRef,
  RouteManifestEntry,
  RouteTreeEntry,
} from './types'
import { serializeTypes } from './types-gen'
import { debounce, fileSystemWatcher } from './watcher'

export const DEFAULT_EXTENSIONS = ['js', 'jsx', 'ts', 'tsx', 'tsrx']
export const DEFAULT_MODULE_ID = 'virtual:file-routes'
export const flagsId = 'filesystem-routing/flags'
export const resolvedFlagsId = `\0${flagsId}`

const HANDLER_REF = /^\$[A-Z]+$/

const isServerConsumer = (name: string, consumer?: string): boolean =>
  (consumer ?? (name === 'client' ? 'client' : 'server')) === 'server'

const toModuleId = (route: RouteManifestEntry, ref: ModuleRef, serverConsumer: boolean): string =>
  serverConsumer && route.server === true && ref.src === route.$component?.src
    ? ref.src
    : toPickId(ref.src, ref.pick)

function stripHandlerRefs(routes: ReadonlyArray<RouteManifestEntry>): Array<RouteManifestEntry> {
  const stripped: Array<RouteManifestEntry> = []
  for (const route of routes) {
    const handlerKeys = Object.keys(route).filter((key) => HANDLER_REF.test(key))
    if (!handlerKeys.length) {
      stripped.push(route)
      continue
    }
    const rest = { ...route }
    for (const key of handlerKeys) {
      delete rest[key]
    }
    if (
      rest.page ||
      Object.keys(rest).some((key) => key.startsWith('$') && rest[key] !== undefined)
    ) {
      stripped.push(rest)
    }
  }
  return stripped
}

function jsCode(): {
  addNamedImport: (name: string, source: string) => string
  addNamespaceImport: (source: string) => string
  getImportStatements: () => string
} {
  const imports = new Map<string, Record<string, string>>()
  const namespaceImports = new Map<string, string>()
  let vars = 0

  function addNamedImport(name: string, source: string): string {
    let names = imports.get(source)
    if (!names) {
      names = {}
      imports.set(source, names)
    }
    const existing = names[name]
    if (existing) {
      return existing
    }
    const alias = `routeData${vars++}`
    names[name] = alias
    return alias
  }

  function addNamespaceImport(source: string): string {
    const existing = namespaceImports.get(source)
    if (existing) {
      return existing
    }
    const alias = `routeModule${namespaceImports.size}`
    namespaceImports.set(source, alias)
    return alias
  }

  function getImportStatements(): string {
    return [
      ...[...imports.entries()].map(
        ([source, names]) =>
          `import { ${Object.entries(names)
            .map(([name, alias]) => `${name} as ${alias}`)
            .join(', ')} } from ${JSON.stringify(source)};`,
      ),
      ...[...namespaceImports.entries()].map(
        ([source, alias]) => `import * as ${alias} from ${JSON.stringify(source)};`,
      ),
    ].join('\n')
  }

  return {
    addNamedImport,
    addNamespaceImport,
    getImportStatements,
  }
}

function normalizeRouteForMatch(path: string): string {
  const stripped = stripRouteGroups(path)
  return stripped.length > 1 ? stripped.replace(/\/+$/, '') || '/' : stripped
}

function createEagerMatcher(
  eager?: EagerRouteMatcher,
): ((route: RouteManifestEntry) => boolean) | undefined {
  if (!eager) {
    return undefined
  }
  if (typeof eager === 'function') {
    return eager
  }
  const patterns = new Set(eager)
  if (!patterns.size) {
    return undefined
  }
  return (route) => patterns.has(route.path) || patterns.has(normalizeRouteForMatch(route.path))
}

function applyEager(
  routes: ReadonlyArray<RouteManifestEntry>,
  isEager?: (route: RouteManifestEntry) => boolean,
): Array<RouteManifestEntry> {
  if (!isEager) {
    return routes as Array<RouteManifestEntry>
  }
  return routes.map((route) => {
    if (!route.$component || route.$component.eager || !isEager(route)) {
      return route
    }
    return {
      ...route,
      $component: { ...route.$component, eager: true },
    }
  })
}

/**
 * Vite delivery plugin that serializes the neutral route manifest into virtual modules.
 */
const escapeRegex = (value: string): string =>
  value.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`)

export function fileRoutes(options: FileRoutesOptions = {}): Array<PluginOption> {
  const virtualId = options.moduleId ?? DEFAULT_MODULE_ID
  const resolveIdFilter = new RegExp(`^(?:${escapeRegex(virtualId)}|${escapeRegex(flagsId)})$`)
  const loadIdFilter = new RegExp(`^(?:${escapeRegex(virtualId)}|${escapeRegex(resolvedFlagsId)})$`)
  const codeSplitting = options.codeSplitting !== false
  const isEager = createEagerMatcher(options.eager)
  const buildInputs = options.buildInputs
    ? Array.isArray(options.buildInputs)
      ? options.buildInputs
      : [options.buildInputs]
    : []
  let defaultRouter = options.router
  let root = process.cwd()

  const getRouter = (environment: string): BaseFileSystemRouter | undefined =>
    options.routers?.[environment] ?? defaultRouter

  let writtenTypesVersion = -1
  async function writeTypes(): Promise<void> {
    if (!options.types) {
      return
    }
    const router = getRouter('client')
    if (!router) {
      return
    }
    const file = resolve(root, options.types === true ? 'src/routes.d.ts' : options.types)
    const routes = applyEager((await router.getRoutes()) ?? [], isEager)
    // The manifest hasn't changed since the last serialization — skip the
    // O(routes) type generation entirely.
    if (router.version === writtenTypesVersion) {
      return
    }
    writtenTypesVersion = router.version
    const contents = serializeTypes(
      virtualId,
      routes,
      buildRouteTree(routes.filter((route) => route.page)),
      dirname(file),
      codeSplitting,
    )

    let previous: string | undefined
    try {
      previous = readFileSync(file, 'utf8')
    } catch {}
    if (previous === contents) {
      return
    }
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, contents)
  }

  return [
    {
      name: 'solid-file-router:routes',
      enforce: 'pre',
      config() {
        return {
          build: {
            rolldownOptions: {
              output: {
                sanitizeFileName: sanitizeChunkFileName,
              },
            },
          },
          ...(options.optimizeDepsExclude?.length
            ? { optimizeDeps: { exclude: options.optimizeDepsExclude } }
            : {}),
        }
      },
      configResolved(config) {
        root = config.root
        if (!defaultRouter) {
          defaultRouter = new PageFileSystemRouter({
            dir: normalizePath(resolve(config.root, options.dir ?? 'src/routes')),
            extensions: options.extensions ?? DEFAULT_EXTENSIONS,
            components: options.components,
            httpMethods: options.httpMethods,
            serverComponents: options.serverComponents,
            toPath: options.toPath,
            toRoute: options.toRoute,
          })
        }
      },
      async buildStart() {
        await writeTypes()
      },
      async configEnvironment(name, _config, env) {
        if (!codeSplitting) {
          return
        }
        if (env.command !== 'build' || !buildInputs.includes(name)) {
          return
        }
        const router = getRouter(name)
        if (!router) {
          return
        }
        const serverConsumer = isServerConsumer(name, _config.consumer)
        const routes = applyEager(
          options.routers?.[name] || serverConsumer
            ? await router.getRoutes()
            : stripHandlerRefs(await router.getRoutes()),
          isEager,
        )

        const input: Array<string> = []
        for (const route of routes) {
          for (const [key, ref] of Object.entries(route)) {
            const moduleRef = ref as ModuleRef | undefined
            if (moduleRef && key.startsWith('$') && !key.startsWith('$$') && !moduleRef.eager) {
              input.push(toModuleId(route, moduleRef, serverConsumer))
            }
          }
        }
        if (!input.length) {
          return
        }
        return { build: { rolldownOptions: { input } } }
      },
      resolveId: {
        filter: { id: resolveIdFilter },
        handler(source) {
          if (source === virtualId) {
            return virtualId
          }
          if (source === flagsId) {
            return resolvedFlagsId
          }
        },
      },
      load: {
        filter: { id: loadIdFilter },
        async handler(loadedId) {
          if (loadedId === resolvedFlagsId) {
            const router = getRouter(this.environment.name)
            const routes = (router && (await router.getRoutes())) ?? []
            const serverRoutes =
              this.environment.mode !== 'build' || routes.some((route) => route.server === true)
            return `export const serverRoutes = ${serverRoutes};`
          }
          if (loadedId !== virtualId) {
            return
          }
          const envRoot = this.environment.config.root
          const isBuild = this.environment.mode === 'build'
          const js = jsCode()
          const environmentName = this.environment.name
          const router = getRouter(environmentName)
          let routes = applyEager((router ? await router.getRoutes() : []) ?? [], isEager)
          const serverConsumer = isServerConsumer(environmentName, this.environment.config.consumer)

          if (!options.routers?.[environmentName] && !serverConsumer) {
            routes = stripHandlerRefs(routes)
          }

          const inlinedRefs = new Map<string, string>()
          if (options.resolveInlineRoute) {
            const pendingRefs = new Map<string, ModuleRef>()
            for (const route of routes) {
              for (const [key, value] of Object.entries(route)) {
                if (key.startsWith('$$') && value && typeof value === 'object' && 'src' in value) {
                  const ref = value as ModuleRef
                  pendingRefs.set(`${ref.src}\0${ref.pick.join(',')}`, ref)
                }
              }
            }
            const resolved = await Promise.all(
              [...pendingRefs.entries()].map(async ([refKey, ref]) => {
                const entry = await options.resolveInlineRoute?.(ref)
                return entry ? ([refKey, entry] as const) : undefined
              }),
            )
            for (const item of resolved) {
              if (!item) {
                continue
              }
              const [refKey, entry] = item
              inlinedRefs.set(refKey, entry.code)
              if (entry.watchFile) {
                this.addWatchFile?.(entry.watchFile)
              }
            }
          }

          // Code fragments (getters, dynamic imports, inlined route configs) are
          // swapped in for JSON string placeholders after serialization; the
          // replacer function keeps `$` sequences in the code literal.
          const codePlaceholders = new Map<string, string>()
          const asCode = (code: string): string => {
            const placeholder = `__SFR_CODE_${codePlaceholders.size}__`
            codePlaceholders.set(placeholder, code)
            return placeholder
          }

          const serializeEntry = (entry: RouteManifestEntry): string => {
            const serialized = JSON.stringify(entry, (key, value) => {
              if (value === undefined) {
                return undefined
              }
              if (key.startsWith('$$')) {
                const ref = value as ModuleRef
                const inlineCode = inlinedRefs.get(`${ref.src}\0${ref.pick.join(',')}`)
                if (inlineCode !== undefined) {
                  return { require: asCode(`() => (${inlineCode})`) }
                }
                const buildId = toModuleId(entry, ref, serverConsumer)
                const refs = ref.pick.map(
                  (pick) => `${JSON.stringify(pick)}: ${js.addNamedImport(pick, buildId)}`,
                )
                return { require: asCode(`() => ({ ${refs.join(', ')} })`) }
              } else if (key.startsWith('$')) {
                const buildId = toModuleId(entry, value, serverConsumer)
                const src = normalizePath(relative(envRoot, buildId))
                if (!codeSplitting || value.eager) {
                  return {
                    src,
                    require: asCode(`() => (${js.addNamespaceImport(buildId)})`),
                  }
                }
                const load = `() => import(${JSON.stringify(buildId)})`
                return {
                  src,
                  build: isBuild ? asCode(load) : undefined,
                  import: asCode(load),
                }
              }
              return value
            })
            return serialized.replaceAll(
              /"(__SFR_CODE_\d+__)"/g,
              (match, placeholder: string) => codePlaceholders.get(placeholder) ?? match,
            )
          }

          const bindings = routes.map(
            (route, index) => `const route${index} = ${serializeEntry(route)};`,
          )
          const tree = buildRouteTree(
            routes
              .map((route, index) => ({ path: route.path, page: route.page, index }))
              .filter((stub) => stub.page),
          )

          const serializeTree = (nodes: Array<RouteTreeEntry>): string =>
            `[${nodes
              .map((node) => {
                const fields = [
                  `...route${String(node.index)}`,
                  `id: ${JSON.stringify(node.id)}`,
                  `path: ${JSON.stringify(node.path)}`,
                ]
                if (node.children) {
                  fields.push(`children: ${serializeTree(node.children)}`)
                }
                return `{ ${fields.join(', ')} }`
              })
              .join(', ')}]`

          return `${js.getImportStatements()}
${bindings.join('\n')}
const routes = [${routes.map((_, index) => `route${index}`).join(', ')}];
export default routes;
export const pageRoutes = ${serializeTree(tree)};
`
        },
      },
    },
    treeShake(),
    fileSystemWatcher(getRouter, virtualId, debounce(writeTypes, 50)),
  ]
}
