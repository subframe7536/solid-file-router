import type { RouteSectionProps } from '@solidjs/router'
import { useHead } from '@solidjs/web'
import type { HeadTag } from '@solidjs/web'
import type { Component } from 'solid-js'
import { createComponent, DEV, Errored, Loading, untrack } from 'solid-js'

import { stripRouteGroups } from './fs/tree'

/** Metadata attached to a route and applied through `useHead`. */
export interface RouteMetadata {
  title?: string
  description?: string
  canonical?: string
  meta?: Array<RouteMetaTag>
  links?: Array<RouteMetadataLink>
}

export interface RouteMetaTag {
  name?: string
  property?: string
  content: string
}

export interface RouteMetadataLink {
  rel: string
  href: string
}

/**
 * Per-route application data carried on `route.info` and collected onto
 * `Router.routeInfo`. Augment it to type the `info` field everywhere:
 *
 * ```ts
 * declare module 'solid-file-router' {
 *   interface RouteInfo {
 *     title: string
 *     order?: number
 *   }
 * }
 * ```
 */
export interface RouteInfo {}

export interface ErrorComponentProps {
  error: unknown
  reset: VoidFunction
}

const REG_DYNAMIC_SEGMENT = /[:*]/

/**
 * The manifest's static page paths: `(group)` segments stripped, dynamic
 * (`:param`/`*splat`) paths dropped. Used for SSG seeding and for
 * `announceRoutes`.
 */
export function staticPathsOf(manifestPaths: ReadonlyArray<string>): Array<string> {
  const paths = new Set<string>()
  for (const manifestPath of manifestPaths) {
    const path = stripRouteGroups(manifestPath)
    if (REG_DYNAMIC_SEGMENT.test(path)) {
      continue
    }
    paths.add(path)
  }
  return [...paths].sort()
}

/** Extension keys this package consumes on top of the official `route` config. */
export interface SfrRouteConfig<T = unknown> {
  /** Loading boundary fallback component. */
  loadingComponent?: Component<RouteSectionProps<T>>
  /** Error boundary fallback component. */
  errorComponent?: Component<ErrorComponentProps>
  /**
   * `false` disables loading/error/metadata inheritance; `{ loading: false }` /
   * `{ error: false }` / `{ metadata: false }` disables it selectively.
   */
  inherit?: boolean | { loading?: boolean; error?: boolean; metadata?: boolean }
  /** Declarative head metadata applied via `useHead`. */
  metadata?: RouteMetadata
  /** Route only exists during development. */
  draft?: boolean
}

/**
 * The `export const route` contract of a route module. Includes the official
 * `route` keys (`preload`, `info`, `matchFilters`, ...) plus this package's
 * extension keys.
 */
export type RouteConfig<T = unknown> = SfrRouteConfig<T> & {
  preload?: (args: unknown) => T
  info?: RouteInfo
  matchFilters?: Record<string, unknown>
  [key: string]: unknown
}

/**
 * Identity helper for a route module's `route` export — types the sfr
 * extension keys the official `FileRouteConfig` does not know.
 */
export function defineRoute<T = unknown>(config: RouteConfig<T>): RouteConfig<T> {
  return config
}

/**
 * Identity helper for a route module's default export — types `props` as
 * `RouteSectionProps` so pages do not need `any`. Safe with the official
 * scanner: it only checks that a default export exists, never the
 * initializer's shape.
 */
export function definePage<T = unknown>(
  component: Component<RouteSectionProps<T>>,
): Component<RouteSectionProps<T>> {
  return component
}

export type RouteEntry = {
  path?: string | Array<string>
  component?: Component<RouteSectionProps>
  children?: ReadonlyArray<RouteEntry> | RouteEntry
  loadingComponent?: Component<RouteSectionProps>
  errorComponent?: Component<ErrorComponentProps>
  inherit?: SfrRouteConfig['inherit']
  metadata?: RouteMetadata
  draft?: boolean
  [key: string]: unknown
}

interface InheritContext {
  loading?: Component<RouteSectionProps>
  error?: Component<ErrorComponentProps>
  metadata?: RouteMetadata
}

function inheritAllowed(
  inherit: SfrRouteConfig['inherit'],
  key: 'loading' | 'error' | 'metadata',
): boolean {
  if (inherit === false) {
    return false
  }
  if (typeof inherit === 'object' && inherit !== null) {
    return inherit[key] !== false
  }
  return true
}

function getMetaKey(tag: RouteMetaTag): string | undefined {
  if (tag.name !== undefined) {
    return `name:${tag.name}`
  }
  return tag.property !== undefined ? `property:${tag.property}` : undefined
}

function mergeMetaTags(
  parent: ReadonlyArray<RouteMetaTag> | undefined,
  child: ReadonlyArray<RouteMetaTag> | undefined,
): Array<RouteMetaTag> | undefined {
  if (!parent?.length) {
    return child ? [...child] : undefined
  }
  if (!child?.length) {
    return [...parent]
  }
  const childKeys = new Set<string>()
  for (const tag of child) {
    const key = getMetaKey(tag)
    if (key !== undefined) {
      childKeys.add(key)
    }
  }
  const merged: Array<RouteMetaTag> = []
  for (const tag of parent) {
    const key = getMetaKey(tag)
    if (key === undefined || !childKeys.has(key)) {
      merged.push(tag)
    }
  }
  merged.push(...child)
  return merged
}

function getLinkKey(link: RouteMetadataLink): string {
  return link.rel === 'canonical' ? 'rel:canonical' : `rel:${link.rel}:${link.href}`
}

function mergeLinks(
  parent: ReadonlyArray<RouteMetadataLink> | undefined,
  child: ReadonlyArray<RouteMetadataLink> | undefined,
): Array<RouteMetadataLink> | undefined {
  if (!parent?.length) {
    return child ? [...child] : undefined
  }
  if (!child?.length) {
    return [...parent]
  }
  const childKeys = new Set(child.map(getLinkKey))
  const merged = parent.filter((link) => !childKeys.has(getLinkKey(link)))
  merged.push(...child)
  return merged
}

/**
 * Merges parent and child `RouteMetadata` by key: child scalar fields override
 * parent fields, `meta` tags replace parent entries with matching `name` or
 * `property`, and `links` deduplicate by `rel` (for `canonical`) or `rel`+`href`.
 */
export function mergeRouteMetadata(
  parent: RouteMetadata | undefined,
  child: RouteMetadata | undefined,
): RouteMetadata | undefined {
  if (!parent) {
    return child
  }
  if (!child) {
    return parent
  }
  const title = child.title ?? parent.title
  const description = child.description ?? parent.description
  const canonical = child.canonical ?? parent.canonical
  const meta = mergeMetaTags(parent.meta, child.meta)
  const links = mergeLinks(parent.links, child.links)
  return {
    ...(title !== undefined ? { title } : {}),
    ...(description !== undefined ? { description } : {}),
    ...(canonical !== undefined ? { canonical } : {}),
    ...(meta !== undefined ? { meta } : {}),
    ...(links !== undefined ? { links } : {}),
  }
}

function metadataToHeadTags(metadata: RouteMetadata): Array<HeadTag> {
  const tags: Array<HeadTag> = []
  if (metadata.title !== undefined) {
    tags.push({ tag: 'title', key: 'title', props: { children: metadata.title } })
  }
  if (metadata.description !== undefined) {
    tags.push({
      tag: 'meta',
      key: 'name:description',
      props: { name: 'description', content: metadata.description },
    })
  }
  if (metadata.canonical !== undefined) {
    tags.push({
      tag: 'link',
      key: 'rel:canonical',
      props: { rel: 'canonical', href: metadata.canonical },
    })
  }
  for (const meta of metadata.meta ?? []) {
    const isName = meta.name !== undefined
    tags.push({
      tag: 'meta',
      key: isName ? `name:${meta.name}` : `property:${meta.property}`,
      props: isName
        ? { name: meta.name, content: meta.content }
        : { property: meta.property, content: meta.content },
    })
  }
  for (const link of metadata.links ?? []) {
    tags.push({
      tag: 'link',
      key: getLinkKey(link),
      props: { rel: link.rel, href: link.href },
    })
  }
  return tags
}

const DevError: Component<ErrorComponentProps> = (props) => {
  if (DEV) {
    console.error(untrack(() => props.error))
  }
  return null
}

function wrapRouteComponent(
  Comp: Component<RouteSectionProps>,
  metadata: RouteMetadata | undefined,
  loading: Component<RouteSectionProps> | undefined,
  error: Component<ErrorComponentProps> | undefined,
): Component<RouteSectionProps> {
  const ErrorComp = error ?? DevError
  const headTags = metadata ? metadataToHeadTags(metadata) : undefined

  return (props) => {
    if (headTags) {
      useHead(headTags)
    }
    return createComponent(Errored, {
      fallback: (err: () => unknown, reset: () => void) =>
        createComponent(ErrorComp, {
          get error() {
            return err()
          },
          reset,
        }),
      get children() {
        return loading
          ? createComponent(Loading, {
              get fallback() {
                return createComponent(loading, props)
              },
              get children() {
                return createComponent(Comp, props)
              },
            })
          : createComponent(Comp, props)
      },
    })
  }
}

interface AdaptResult {
  routes: Array<RouteEntry>
  routeInfo: Record<string, RouteInfo>
  routeMetadata: Record<string, RouteMetadata>
}

export interface RouteMetaCollection {
  routeInfo: Record<string, RouteInfo>
  routeMetadata: Record<string, RouteMetadata>
}

/**
 * Collects `routeInfo` and `routeMetadata` from a route-definition tree
 * without wrapping components or creating a router instance.
 */
export function collectRouteMeta(entries: ReadonlyArray<RouteEntry>): RouteMetaCollection {
  const routeInfo: Record<string, RouteInfo> = {}
  const routeMetadata: Record<string, RouteMetadata> = {}

  const visit = (
    entry: RouteEntry,
    parentPath: string,
    parentMetadata: RouteMetadata | undefined,
  ): void => {
    if (!DEV && entry.draft === true) {
      return
    }
    const childPath = typeof entry.path === 'string' ? entry.path : ''
    const path = (parentPath.endsWith('/') ? parentPath.slice(0, -1) : parentPath) + childPath
    const key = path || '/'
    const info = entry.info as RouteInfo | undefined
    if (info) {
      routeInfo[key] = info
    }
    const metadata = inheritAllowed(entry.inherit, 'metadata')
      ? mergeRouteMetadata(parentMetadata, entry.metadata)
      : entry.metadata
    if (metadata) {
      routeMetadata[key] = metadata
    }
    if (entry.children) {
      const children = Array.isArray(entry.children) ? entry.children : [entry.children]
      for (const child of children) {
        visit(child, path, metadata)
      }
    }
  }

  for (const entry of entries) {
    visit(entry, '', undefined)
  }

  return { routeInfo, routeMetadata }
}

/**
 * Depth-first adaptation of the official `fileRoutes()` route-definition
 * tree: inherited loading/error boundaries, `useHead` metadata and
 * production draft filtering.
 */
export function adaptFileRoutes(entries: ReadonlyArray<RouteEntry>): AdaptResult {
  const routeInfo: Record<string, RouteInfo> = {}
  const routeMetadata: Record<string, RouteMetadata> = {}

  const visit = (
    entry: RouteEntry,
    parent: InheritContext,
    parentPath: string,
  ): RouteEntry | undefined => {
    if (!DEV && entry.draft === true) {
      return undefined
    }
    const loading = inheritAllowed(entry.inherit, 'loading')
      ? (entry.loadingComponent ?? parent.loading)
      : entry.loadingComponent
    const error = inheritAllowed(entry.inherit, 'error')
      ? (entry.errorComponent ?? parent.error)
      : entry.errorComponent
    const effectiveMetadata = inheritAllowed(entry.inherit, 'metadata')
      ? mergeRouteMetadata(parent.metadata, entry.metadata)
      : entry.metadata
    const childPath = typeof entry.path === 'string' ? entry.path : ''
    const path = (parentPath.endsWith('/') ? parentPath.slice(0, -1) : parentPath) + childPath
    const key = path || '/'
    const info = entry.info as RouteInfo | undefined
    if (info) {
      routeInfo[key] = info
    }
    if (effectiveMetadata) {
      routeMetadata[key] = effectiveMetadata
    }
    const context: InheritContext = { loading, error, metadata: effectiveMetadata }
    const children = entry.children
      ? (Array.isArray(entry.children) ? entry.children : [entry.children]).flatMap((child) => {
          const adapted = visit(child, context, path)
          return adapted ? [adapted] : []
        })
      : undefined
    const {
      loadingComponent: _l,
      errorComponent: _e,
      inherit: _i,
      metadata: ownMetadata,
      draft: _d,
      ...rest
    } = entry
    // Ancestor layouts already register their own `useHead` tags; only apply
    // merged metadata on routes that declare their own `metadata`.
    const headMetadata = ownMetadata ? effectiveMetadata : undefined
    return {
      ...rest,
      component:
        entry.component || loading || error || headMetadata
          ? wrapRouteComponent(entry.component ?? (() => null), headMetadata, loading, error)
          : undefined,
      children: children?.length ? children : undefined,
    }
  }

  const routes = entries.flatMap((entry) => {
    const adapted = visit(entry, {}, '')
    return adapted ? [adapted] : []
  })

  return { routes, routeInfo, routeMetadata }
}
