import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { isAbsolute, posix, relative, resolve } from 'node:path'
import { isDeepStrictEqual } from 'node:util'

import { normalizePath } from 'vite'
import type { Plugin } from 'vite'

import { hashString, PACKAGE_NAME, VID_EXTRACT, VID_MDX_ROUTE } from '../const'
import type { ModuleRef } from '../fs'

import { serializeJavaScriptValue } from './frontmatter'
import {
  compileMdxRouteDocument,
  extractMdxRouteData,
  renderMdxComponentModule,
  renderMdxRouteModule,
} from './router'
import type {
  CompiledMdxRouteData,
  ExtractedMdxRouteData,
  MdxLoadContext,
  MdxOptions,
  MdxRouteConfig,
} from './router'

const REG_MARKDOWN_MODULE_ID = /\.(?:md|mdx)(?:\?.*)?$/i
const REG_MARKDOWN_PATH = /\.(?:md|mdx)$/i
/**
 * Query keys that may accompany a markdown module this plugin should compile:
 * export picking added by the route manifest (`pick`, `lang.*`) and Vite's
 * own cache-busting/import markers. Anything else (`?raw`, `?url`,
 * `?inline`, `?worker`, ...) belongs to another loader and is left alone.
 */
const COMPILABLE_QUERY_KEYS = new Set(['pick', 't', 'v', 'import'])
const REG_MDX_ROUTE_VIRTUAL_ID = new RegExp(
  `^${VID_MDX_ROUTE.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`)}`,
)
const REG_MDX_ROUTE_RESOLVED_ID = /\/node_modules\/\.sfr-mdx-route\/[^/]+\.tsx(?:\?.*)?$/
const MDX_COMPONENTS_CANDIDATES = [
  'src/mdx-components.tsx',
  'src/mdx-components.ts',
  'src/mdx-components.jsx',
  'src/mdx-components.js',
  'mdx-components.tsx',
  'mdx-components.ts',
  'mdx-components.jsx',
  'mdx-components.js',
] as const

function stripQuery(id: string): string {
  return id.split('?')[0] ?? id
}

/** Whether a module id is a Markdown/MDX module this plugin should compile. */
export function isCompilableMarkdownId(id: string): boolean {
  const queryStart = id.indexOf('?')
  const path = queryStart === -1 ? id : id.slice(0, queryStart)
  if (!REG_MARKDOWN_PATH.test(path)) {
    return false
  }
  if (queryStart === -1) {
    return true
  }
  for (const key of new URLSearchParams(id.slice(queryStart + 1)).keys()) {
    if (!COMPILABLE_QUERY_KEYS.has(key) && !key.startsWith('lang.')) {
      return false
    }
  }
  return true
}

/**
 * Absolute files whose creation or removal changes which components module
 * MDX compiles against: the explicit `mdx.components` path, or every
 * auto-discovery candidate. Package specifiers and `providerImportSource`
 * are never watched.
 */
function getComponentsWatchFiles(options: MdxOptions<unknown>, root: string): Set<string> {
  const files = new Set<string>()
  if (options.providerImportSource || !root) {
    return files
  }
  if (options.components) {
    files.add(normalizePath(resolve(root, options.components)))
    return files
  }
  for (const rel of MDX_COMPONENTS_CANDIDATES) {
    files.add(normalizePath(resolve(root, rel)))
  }
  return files
}

function resolveStaticComponentsSource(
  options: MdxOptions<unknown>,
  root: string,
): string | undefined {
  if (options.providerImportSource) {
    return options.providerImportSource
  }
  if (options.components) {
    const spec = options.components
    if (isAbsolute(spec)) {
      return normalizePath(spec)
    }
    if (root && (spec.startsWith('./') || spec.startsWith('../'))) {
      return normalizePath(resolve(root, spec))
    }
    if (root) {
      const candidate = resolve(root, spec)
      if (existsSync(candidate)) {
        return normalizePath(candidate)
      }
    }
    return spec
  }
  if (!root) {
    return undefined
  }
  for (const rel of MDX_COMPONENTS_CANDIDATES) {
    const candidate = resolve(root, rel)
    if (existsSync(candidate)) {
      return normalizePath(candidate)
    }
  }
  return undefined
}

export type MdxContextResolver = (sourcePath: string) => {
  path?: string
  routePath?: string
}

export interface MdxPluginIntegration {
  plugin: Plugin
  resolveInlineRoute: (ref: ModuleRef) => Promise<{ code: string; watchFile?: string } | undefined>
}

/**
 * Creates the MDX Vite plugin together with an inline `$$route` resolver used
 * by `fileRouter` to embed MDX route configs directly into `virtual:routes`.
 */
export function createMdxIntegration<TData = unknown>(
  options: false | MdxOptions<TData>,
  resolveContext?: MdxContextResolver,
): MdxPluginIntegration {
  let root = ''
  const routeSources = new Map<string, string>()
  const inlinedRouteSources = new Set<string>()
  const lastRouteConfigs = new Map<string, MdxRouteConfig>()
  const cache = new Map<string, { source: string; promise: Promise<CompiledMdxRouteData> }>()
  const routeCache = new Map<string, { source: string; promise: Promise<ExtractedMdxRouteData> }>()

  function resolveMdxContext(sourcePath: string): MdxLoadContext<TData> {
    const resolved = resolveContext?.(sourcePath)
    const fallbackPath = root
      ? normalizePath(relative(root, sourcePath)).replace(/\.[^./]+$/, '')
      : sourcePath
    return {
      path: resolved?.path ?? fallbackPath,
      ...(resolved?.routePath !== undefined ? { routePath: resolved.routePath } : {}),
      sourcePath,
    }
  }

  // Components module resolution (up to eight `existsSync` probes) is cached
  // and only recomputed when a watched candidate is added or removed.
  let componentsSource: { value: string | undefined } | undefined

  function getComponentsSource(): string | undefined {
    componentsSource ??= {
      value: resolveStaticComponentsSource(options as MdxOptions<unknown>, root),
    }
    return componentsSource.value
  }

  function resolveCompileOptions(): MdxOptions<TData> {
    const mdxOptions = options as MdxOptions<TData>
    const providerImportSource = getComponentsSource()
    if (!providerImportSource || providerImportSource === mdxOptions.providerImportSource) {
      return mdxOptions
    }
    return { ...mdxOptions, providerImportSource }
  }

  function compileCached(source: string, rawSourcePath: string): Promise<CompiledMdxRouteData> {
    const sourcePath = normalizePath(rawSourcePath)
    const cached = cache.get(sourcePath)
    if (cached && cached.source === source) {
      return cached.promise
    }
    const promise = compileMdxRouteDocument(
      source,
      sourcePath,
      resolveCompileOptions(),
      resolveMdxContext(sourcePath),
    )
      .then((compiled) => {
        lastRouteConfigs.set(sourcePath, compiled.routeConfig)
        return compiled
      })
      .catch((error: unknown) => {
        if (cache.get(sourcePath)?.promise === promise) {
          cache.delete(sourcePath)
        }
        throw error
      })
    cache.set(sourcePath, { source, promise })
    return promise
  }

  function loadRouteCached(source: string, rawSourcePath: string): Promise<ExtractedMdxRouteData> {
    const sourcePath = normalizePath(rawSourcePath)
    const fullCached = cache.get(sourcePath)
    if (fullCached && fullCached.source === source) {
      return fullCached.promise
    }
    const mdxOptions = options as MdxOptions<TData>
    if (!mdxOptions.extendRoute && mdxOptions.extendLoad) {
      return compileCached(source, sourcePath)
    }
    const cached = routeCache.get(sourcePath)
    if (cached && cached.source === source) {
      return cached.promise
    }
    const promise = extractMdxRouteData(
      source,
      sourcePath,
      mdxOptions,
      resolveMdxContext(sourcePath),
    )
      .then((extracted) => {
        lastRouteConfigs.set(sourcePath, extracted.routeConfig)
        return extracted
      })
      .catch((error: unknown) => {
        if (routeCache.get(sourcePath)?.promise === promise) {
          routeCache.delete(sourcePath)
        }
        throw error
      })
    routeCache.set(sourcePath, { source, promise })
    return promise
  }

  async function resolveInlineRoute(
    ref: ModuleRef,
  ): Promise<{ code: string; watchFile?: string } | undefined> {
    if (!options || !ref.src.startsWith(VID_MDX_ROUTE)) {
      return undefined
    }
    const rawSourcePath = ref.src.slice(VID_MDX_ROUTE.length)
    const sourcePath = normalizePath(rawSourcePath)
    inlinedRouteSources.add(sourcePath)
    const source = await readFile(sourcePath, 'utf8')
    const extracted = await loadRouteCached(source, sourcePath)
    const picked: Record<string, unknown> = {}
    for (const key of ref.pick) {
      if (key === 'route') {
        picked.route = extracted.routeConfig
      } else if (key === 'frontmatter') {
        picked.frontmatter = extracted.frontmatter
      }
    }
    let code: string
    try {
      code = serializeJavaScriptValue(picked)
    } catch (error) {
      throw new Error(`${(error as Error).message} (in ${sourcePath})`, { cause: error })
    }
    return { code, watchFile: sourcePath }
  }

  const plugin: Plugin = {
    name: `${PACKAGE_NAME}:mdx`,
    apply: () => !!options,
    configResolved(config) {
      root = config.root
      componentsSource = undefined
    },
    configureServer(server) {
      const invalidateMdxModules = (file: string): void => {
        if (!options) {
          return
        }
        const watchFiles = getComponentsWatchFiles(options as MdxOptions<unknown>, root)
        if (!watchFiles.has(normalizePath(file))) {
          return
        }
        componentsSource = undefined
        cache.clear()
        for (const env of Object.values(server.environments)) {
          for (const mod of env.moduleGraph.idToModuleMap.values()) {
            if (mod.id && isCompilableMarkdownId(mod.id)) {
              env.moduleGraph.invalidateModule(mod)
              if (env.name === 'client') {
                void env.reloadModule(mod)
              }
            }
          }
        }
      }
      server.watcher.on('add', invalidateMdxModules)
      server.watcher.on('unlink', invalidateMdxModules)
    },
    async handleHotUpdate({ file, server }) {
      const sourcePath = normalizePath(file)
      const prevRouteConfig = lastRouteConfigs.get(sourcePath)
      cache.delete(sourcePath)
      routeCache.delete(sourcePath)
      if (!options || !inlinedRouteSources.has(sourcePath) || !server?.environments) {
        return
      }
      try {
        const source = await readFile(sourcePath, 'utf8')
        const next = await loadRouteCached(source, sourcePath)
        if (!isDeepStrictEqual(prevRouteConfig, next.routeConfig)) {
          for (const env of Object.values(server.environments)) {
            const mod = env.moduleGraph.getModuleById(VID_EXTRACT)
            if (!mod) {
              continue
            }
            env.moduleGraph.invalidateModule(mod)
            if (env.name === 'client') {
              void env.reloadModule(mod)
            }
          }
        }
      } catch {
        // File deletion/rename is handled by fileSystemWatcher.
      }
    },
    resolveId: {
      filter: { id: REG_MDX_ROUTE_VIRTUAL_ID },
      handler(id) {
        const [pathname, query] = id.split('?')
        if (!pathname?.startsWith(VID_MDX_ROUTE)) {
          return
        }
        const src = pathname.slice(VID_MDX_ROUTE.length)
        const resolved = `${posix.join(normalizePath(root), 'node_modules/.sfr-mdx-route')}/${hashString(src)}.tsx`
        routeSources.set(resolved, src)
        return query ? `${resolved}?${query}` : resolved
      },
    },
    load: {
      filter: { id: REG_MDX_ROUTE_RESOLVED_ID },
      async handler(id) {
        if (!options) {
          return
        }
        const src = routeSources.get(stripQuery(id))
        if (src === undefined) {
          return
        }
        const source = await readFile(src, 'utf8')
        const extracted = await loadRouteCached(source, src)
        return renderMdxRouteModule(extracted).code
      },
    },
    transform: {
      order: 'pre',
      filter: { id: REG_MARKDOWN_MODULE_ID },
      async handler(code, fullId) {
        if (!options || !isCompilableMarkdownId(fullId)) {
          return
        }
        const sourcePath = stripQuery(fullId)
        const compiled = await compileCached(code, sourcePath)
        try {
          return renderMdxComponentModule(compiled).code
        } catch (error) {
          throw new Error(`${(error as Error).message} (in ${sourcePath})`, { cause: error })
        }
      },
    },
  }

  return { plugin, resolveInlineRoute }
}

/** Compiles Markdown route modules and serves their `$$route` virtual modules. */
export function createMdxPlugin<TData = unknown>(
  options: false | MdxOptions<TData>,
  resolveContext?: MdxContextResolver,
): Plugin {
  return createMdxIntegration(options, resolveContext).plugin
}
