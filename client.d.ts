declare module 'virtual:routes' {
  /** A code-split ref: the delivery adapter emits it as a dynamic import. */
  export interface FileRouteLazyRef<M = Record<string, unknown>> {
    src: string
    import(): Promise<M>
  }
  /** An eager ref: its picked exports are imported statically. */
  export interface FileRouteEagerRef<M = Record<string, unknown>> {
    src?: string
    require(): M
  }
  export interface FileRouteEntry {
    path: string
    page?: boolean
    server?: boolean
    $component?: FileRouteLazyRef<any> | FileRouteEagerRef<any>
    $$route?: FileRouteEagerRef<any>
    [key: string]: unknown
  }
  export interface FileRouteTreeEntry extends FileRouteEntry {
    id: string
    children?: readonly FileRouteTreeEntry[]
  }
  /**
   * Literal manifest types, filled in by the generated route declarations
   * (`output`, default `src/routes.d.ts`). Empty until the file is generated,
   * in which case the manifest falls back to the generic entry arrays.
   */
  export interface FileRoutesRegister {}
  type RegisteredRoutes<K extends string, Fallback> = FileRoutesRegister extends Record<K, infer T>
    ? T
    : Fallback
  const routes: RegisteredRoutes<'routes', readonly FileRouteEntry[]>
  export default routes
  export const pageRoutes: RegisteredRoutes<'pageRoutes', readonly FileRouteTreeEntry[]>
}

declare module '*.mdx' {
  import type { Component } from 'solid-js'
  import type { MDXContentProps, MdxHeading, MdxRouteConfig } from 'solid-file-router/mdx'

  export type { MDXContentProps }

  /** Parsed YAML frontmatter (all keys, including route keys). */
  export const frontmatter: Record<string, unknown>
  /** Extracted Markdown headings (`[]` when `mdx.headings` is not enabled). */
  export const headings: ReadonlyArray<MdxHeading>
  /** Route config derived from frontmatter (`info`, `metadata`, `draft`, ...). */
  export const route: MdxRouteConfig

  const MDXContent: Component<MDXContentProps>
  export default MDXContent
}

declare module '*.md' {
  import type { Component } from 'solid-js'
  import type { MDXContentProps, MdxHeading, MdxRouteConfig } from 'solid-file-router/mdx'

  export type { MDXContentProps }

  /** Parsed YAML frontmatter (all keys, including route keys). */
  export const frontmatter: Record<string, unknown>
  /** Extracted Markdown headings (`[]` when `mdx.headings` is not enabled). */
  export const headings: ReadonlyArray<MdxHeading>
  /** Route config derived from frontmatter (`info`, `metadata`, `draft`, ...). */
  export const route: MdxRouteConfig

  const MDXContent: Component<MDXContentProps>
  export default MDXContent
}
