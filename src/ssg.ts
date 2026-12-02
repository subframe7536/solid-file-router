import { readFile } from 'node:fs/promises'
import { dirname, join, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'

import { runPrerender } from 'prerender-crawler'
import type { PrerenderOptions } from 'prerender-crawler'
import { normalizePath } from 'vite'
import type { Connect, Plugin } from 'vite'

import { logger } from './const'
import { staticPathsOf } from './route'

export { staticPathsOf }

export type PrerenderRoutesSource =
  | ReadonlyArray<string>
  | ((routes: ReadonlyArray<string>) => ReadonlyArray<string> | Promise<ReadonlyArray<string>>)

/**
 * SSG configuration: the seed source and server entry are this package's own
 * options; every other field is passed through to the official
 * `prerender-crawler` engine (`crawlLinks`, `hintHeader`, `retries`,
 * `integrations`, `emitPages`, ...). `autoSubfolderIndex` is fixed to keep the
 * flat `/x` → `x.html` naming convention the preview fallback serves.
 */
export interface SsgOptions extends Omit<PrerenderOptions, 'pages' | 'autoSubfolderIndex'> {
  /**
   * Controls when the SSG plugin is active:
   * - `true` (default): prerenders on `vite build` and serves prerendered pages/404s on `vite preview`.
   * - `'build-only'`: prerenders on `vite build` only; leaves `vite preview` untouched.
   * - `false`: disables SSG completely.
   * @default true
   */
  enable?: boolean | 'build-only'
  /**
   * Routes to prerender. Defaults to all static manifest routes (no `:param`
   * or `*splat` segments); discovered links still extend the crawl unless
   * `crawlLinks` is disabled.
   */
  routes?: PrerenderRoutesSource
  /**
   * Maximum concurrent prerenders.
   * @default 4
   */
  concurrency?: number
  /**
   * Custom server entry for non-start-mode setups: a built JavaScript module
   * (loaded with Node's native `import()`, so not `.ts`/`.tsx`), resolved
   * against the Vite root. It must export `handleRequest(request)` or a
   * default `{ fetch(request) }`, returning `Response | string`.
   */
  serverEntry?: string
  /**
   * Static output directory.
   * @default 'dist/client'
   */
  outDir?: string
}

type RequestHandler = (request: Request) => Promise<Response | string>

function assertRoutePath(route: string): void {
  if (!route.startsWith('/')) {
    throw new Error(`[solid-file-router] Invalid prerender route "${route}" — must start with /`)
  }
}

export function normalizeRoutePath(route: string): string {
  assertRoutePath(route)
  return route.length > 1 ? route.replace(/\/+$/, '') || '/' : route
}

/**
 * The file a prerendered route is written to. Routes are normalized before
 * prerendering, so `/x` and `/x/` both map to `x.html`; `/` maps to
 * `index.html`.
 */
export function getPrerenderAssetFileName(route: string): string {
  const normalized = normalizeRoutePath(route)
  return normalized === '/' ? 'index.html' : `${normalized.slice(1)}.html`
}

async function resolveHandler(
  options: SsgOptions,
  root: string,
  outDir: string,
): Promise<RequestHandler> {
  const entry = options.serverEntry
    ? resolve(root, options.serverEntry)
    : join(dirname(outDir), 'server/server.js')
  const specifier = `${pathToFileURL(entry).href}?t=${Date.now()}`
  const mod = (await import(/* @vite-ignore */ specifier)) as {
    handleRequest?: RequestHandler
    default?: { fetch?: RequestHandler }
  }
  const handler = mod.handleRequest ?? mod.default?.fetch
  if (!handler) {
    throw new Error(
      `[solid-file-router] Cannot find a request handler at ${entry}. ` +
        'Enable `solid({ start: true, ssr: true })` or set `ssg.serverEntry`.',
    )
  }
  return handler
}

interface PreviewRequest {
  url?: string
  headers: Record<string, string | Array<string> | undefined>
}

interface PreviewResponse {
  setHeader: (name: string, value: string) => void
  statusCode: number
  end: (body?: string) => void
}

/**
 * Maps a request URL to its prerendered file inside `outDir`, or `undefined`
 * when the URL is malformed, outside `base`, or escapes `outDir`.
 */
export function resolvePrerenderedFile(
  outDir: string,
  url: string | undefined,
  base = '/',
): string | undefined {
  let pathname: string
  try {
    pathname = decodeURIComponent(new URL(url ?? '/', 'http://localhost').pathname)
  } catch {
    return undefined
  }
  if (base !== '/') {
    const prefix = base.endsWith('/') ? base.slice(0, -1) : base
    if (pathname !== prefix && !pathname.startsWith(`${prefix}/`)) {
      return undefined
    }
    pathname = pathname.slice(prefix.length) || '/'
  }
  const root = resolve(outDir)
  const file = resolve(root, getPrerenderAssetFileName(pathname))
  return file.startsWith(`${root}${sep}`) ? file : undefined
}

/** Preview fallback: serves prerendered pages and `404.html` for misses. */
export function createPreviewFallbackMiddleware(
  outDir: string,
  base = '/',
): (req: PreviewRequest, res: PreviewResponse, next: () => void) => Promise<void> {
  return async (req, res, next) => {
    const acceptsHtml = String(req.headers.accept ?? '').includes('text/html')
    if (!acceptsHtml) {
      return next()
    }
    const file = resolvePrerenderedFile(outDir, req.url, base)
    if (file === undefined) {
      return next()
    }
    try {
      const html = await readFile(file, 'utf8')
      res.setHeader('content-type', 'text/html')
      res.end(html)
      return
    } catch {
      /* fall through to 404 */
    }
    try {
      const html = await readFile(join(outDir, '404.html'), 'utf8')
      res.setHeader('content-type', 'text/html')
      res.statusCode = 404
      res.end(html)
    } catch {
      return next()
    }
  }
}

/**
 * SSG prerenderer over the official `prerender-crawler` engine: seeds the
 * manifest's static routes, dispatches through the start handler
 * (`handleRequest`) in-process, and lets the crawl discover linked pages.
 */
export function createSsgPlugin(
  options: SsgOptions | false | undefined,
  getRoutes?: () => ReadonlyArray<string>,
): Plugin {
  const enable = options ? (options.enable ?? true) : false
  let root = ''
  let outDir = ''
  let base = '/'
  let hasSsrEnv = false
  return {
    name: 'solid-file-router:ssg',
    apply(_config, env) {
      if (enable === false) {
        return false
      }
      if (enable === 'build-only') {
        return env.command === 'build'
      }
      return true
    },
    configResolved(config) {
      root = config.root
      // Relative (`./`) and absolute-URL bases do not prefix preview paths.
      base = config.base?.startsWith('/') ? config.base : '/'
      outDir = resolve(root, (options && options.outDir) || 'dist/client')
      hasSsrEnv = 'ssr' in (config.environments ?? {})
    },
    async closeBundle() {
      if (!options || enable === false) {
        return
      }
      // run after the server bundle exists: on the ssr environment when start
      // mode produced one, otherwise on the client environment
      if (hasSsrEnv ? this.environment.name !== 'ssr' : this.environment.name !== 'client') {
        return
      }
      const manifestPaths = getRoutes?.() ?? []
      let routes = staticPathsOf(manifestPaths)
      if (options.routes !== undefined) {
        const provided =
          typeof options.routes === 'function' ? await options.routes(routes) : options.routes
        routes = [...provided]
      }
      if (!routes.some((route) => route.endsWith('/404'))) {
        routes.push('/404')
      }
      const handler = await resolveHandler(options, root, outDir)
      const {
        enable: _enable,
        routes: _routes,
        concurrency,
        serverEntry: _serverEntry,
        outDir: _outDir,
        ...engineOptions
      } = options
      const result = await runPrerender({
        ...engineOptions,
        transport: {
          fetch: async (request) => {
            const response = await handler(request)
            return typeof response === 'string'
              ? new Response(response, { headers: { 'content-type': 'text/html' } })
              : response
          },
        },
        outDir,
        pages: routes.map(normalizeRoutePath),
        concurrency: concurrency ?? 4,
        autoSubfolderIndex: false,
      })
      const emitted = result.pages.filter((page) => page.emitted).length
      logger.info(`prerendered ${emitted} routes to ${normalizePath(outDir)}`)
      if (result.skipped.length > 0) {
        logger.warn(
          `skipped ${result.skipped.length} routes: ${result.skipped.map((page) => page.path).join(', ')}`,
        )
      }
    },
    configurePreviewServer(server) {
      if (!options || enable !== true) {
        return
      }
      // Register pre-internal so the fallback wins over vite's own SPA
      // fallback — an SSG preview must serve prerendered files and real 404s.
      server.middlewares.use(
        createPreviewFallbackMiddleware(outDir, base) as unknown as Connect.NextHandleFunction,
      )
    },
  }
}
