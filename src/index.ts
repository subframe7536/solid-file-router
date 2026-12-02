import { createRouter } from '@solidjs/router'
import type { RoutePaths } from '@solidjs/router'
import { fileRoutes } from '@solidjs/router/fs'
import type { FileRoutesFrom } from '@solidjs/router/fs'
import { getRequestEvent } from '@solidjs/web'
import type { ResponseStub } from '@solidjs/web'
import { announcePages } from 'prerender-crawler/announce'
import { createComponent, createContext, useContext } from 'solid-js'
import manifest, { pageRoutes } from 'virtual:routes'
import type { FileRouteTreeEntry } from 'virtual:routes'

import { adaptFileRoutes, collectRouteMeta, staticPathsOf } from './route'
import type { RouteEntry, RouteInfo, RouteMetaCollection, RouteMetadata } from './route'

export {
  adaptFileRoutes,
  collectRouteMeta,
  definePage,
  defineRoute,
  staticPathsOf,
  type ErrorComponentProps,
  type RouteConfig,
  type SfrRouteConfig,
  type RouteEntry,
  type RouteInfo,
  type RouteMetaCollection,
} from './route'
export type { RouteMetadata, RouteMetaTag, RouteMetadataLink } from './route'
export { announcePages } from 'prerender-crawler/announce'

export interface FileRouterOptions {
  /** Manifest tree injection point — defaults to the `virtual:routes` module. */
  routes?: ReadonlyArray<FileRouteTreeEntry>
  /** Extra `createRouter` config (`base`, `preloadLinks`, ...) passed through. */
  router?: Parameters<typeof createRouter>[0]
}

/**
 * The typed `paths` proxy for the generated manifest. Falls back to `any`
 * until the route declarations (`output`) are generated.
 */
export type FileRoutePaths = RoutePaths<FileRoutesFrom<typeof pageRoutes>>

export interface FileRouter extends Omit<ReturnType<typeof createRouter>, 'paths'> {
  (
    props: Parameters<ReturnType<typeof createRouter>>[0],
  ): ReturnType<ReturnType<typeof createRouter>>
  /** Typed path builders derived from the route manifest. */
  readonly paths: FileRoutePaths
  /** The adapted route-definition tree passed to `createRouter`. */
  fileRoutes: Array<RouteEntry>
  /** Collected route `info` keyed by group-stripped path. */
  routeInfo: Record<string, RouteInfo>
  /** Collected route `metadata` keyed by group-stripped path. */
  routeMetadata: Record<string, RouteMetadata>
}

const ROUTE_DATA_CONTEXT_ID = Symbol.for('solid-file-router.routeDataContext')
const RouteDataContext = createContext<RouteMetaCollection | null>(null)
Object.assign(RouteDataContext, { id: ROUTE_DATA_CONTEXT_ID })

let activeRouteData: RouteMetaCollection | undefined
let defaultRouteData: RouteMetaCollection | undefined

function getDefaultRouteData(): RouteMetaCollection {
  return (defaultRouteData ??= collectRouteMeta(
    fileRoutes(pageRoutes) as ReadonlyArray<RouteEntry>,
  ))
}

/**
 * Returns the collected route `info` map without importing the app's `Router`
 * instance, avoiding circular imports when route modules need route metadata.
 */
export function getRouteInfo(): Readonly<Record<string, RouteInfo>> {
  return (activeRouteData ?? getDefaultRouteData()).routeInfo
}

/**
 * Returns the collected route `metadata` map without importing the app's
 * `Router` instance.
 */
export function getRouteMetadata(): Readonly<Record<string, RouteMetadata>> {
  return (activeRouteData ?? getDefaultRouteData()).routeMetadata
}

/**
 * Reads the collected route `info` map from the active router context, falling
 * back to `getRouteInfo()` when called outside `<Router>`.
 */
export function useRouteInfo(): Readonly<Record<string, RouteInfo>> {
  return useContext(RouteDataContext)?.routeInfo ?? getRouteInfo()
}

/**
 * Reads the collected route `metadata` map from the active router context,
 * falling back to `getRouteMetadata()` when called outside `<Router>`.
 */
export function useRouteMetadata(): Readonly<Record<string, RouteMetadata>> {
  return useContext(RouteDataContext)?.routeMetadata ?? getRouteMetadata()
}

/** Creates the application router instance from the generated route manifest. */
export function createFileRouter(options?: FileRouterOptions): FileRouter {
  const entries = options?.routes ?? pageRoutes
  const adapted = adaptFileRoutes(fileRoutes(entries) as ReadonlyArray<RouteEntry>)
  const routeData: RouteMetaCollection = {
    routeInfo: adapted.routeInfo,
    routeMetadata: adapted.routeMetadata,
  }
  activeRouteData = routeData
  const BaseRouter = createRouter({ ...options?.router, routes: adapted.routes })
  const Router = ((props: Parameters<typeof BaseRouter>[0]) =>
    createComponent(RouteDataContext, {
      value: routeData,
      get children() {
        return createComponent(BaseRouter, props)
      },
    })) as typeof BaseRouter
  Object.assign(Router, BaseRouter, {
    fileRoutes: adapted.routes,
    routeInfo: adapted.routeInfo,
    routeMetadata: adapted.routeMetadata,
  })
  // `paths` is a lazy, non-enumerable getter on the base instance, which
  // `Object.assign` skips — forward it explicitly.
  Object.defineProperty(Router, 'paths', { get: () => BaseRouter.paths })
  return Router as unknown as FileRouter
}

let staticPages: Array<string> | undefined

/**
 * Tells a prerender crawl which pages exist: the manifest's static routes
 * plus `extraPaths` (e.g. dynamic routes the app expands from data). Called
 * during server render — reads the ambient request event and sets the
 * `x-prerender` hint header only when the request is the crawler's, so a
 * regular visitor's response is untouched; a no-op on the client.
 *
 * ```tsx
 * // src/App.tsx
 * const Router = createFileRouter()
 * export default () => {
 *   announceRoutes()
 *   return <Router>{(props) => <>{props.children}</>}</Router>
 * }
 * ```
 */
export function announceRoutes(
  extraPaths: ReadonlyArray<string> = [],
  options: { header?: string } = {},
): boolean {
  const event = getRequestEvent()
  const response = (event as { response?: ResponseStub } | undefined)?.response
  if (!event || !response || response.committed) {
    return false
  }
  const pages = (staticPages ??= staticPathsOf(manifest.map((entry) => entry.path)))
  return announcePages(event.request, response.headers, [...pages, ...extraPaths], options)
}
