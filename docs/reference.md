# Reference

Complete public API: plugin options, runtime exports, route config, generated
types, virtual modules, and the `api` subpath.

| Entry                      | Contents                                                       |
| -------------------------- | -------------------------------------------------------------- |
| `solid-file-router`        | Runtime: `createFileRouter`, route helpers, route-data readers |
| `solid-file-router/plugin` | Vite preset `fileRouter()`, file-system routers, option types  |
| `solid-file-router/mdx`    | MDX jsx-runtime and component types                            |
| `solid-file-router/api`    | HTTP handler matching/dispatch over the route manifest         |
| `solid-file-router/client` | Ambient types for `virtual:routes`, `*.md`, `*.mdx`            |

## Plugin — `solid-file-router/plugin`

```ts
import { fileRouter } from 'solid-file-router/plugin'

fileRouter<TData = unknown>(options?: FileRouterPluginOption<TData>): PluginOption[]
```

| Option     | Type                    | Default             | Notes                                                                                                 |
| ---------- | ----------------------- | ------------------- | ----------------------------------------------------------------------------------------------------- |
| `pagesDir` | `PagesDirOption`        | `'src/pages'`       | A dir, a `PagesDirConfig`, or an array of both; resolved against the Vite root; ignored with `router` |
| `ignore`   | `readonly string[]`     | `[]`                | Globs relative to `pagesDir`; `_`-prefixed files never need it; ignored with `router`                 |
| `output`   | `string`                | `'src/routes.d.ts'` | Generated route declarations, resolved against the Vite root                                          |
| `lazy`     | `boolean`               | `true`              | `false` disables route code splitting                                                                 |
| `eager`    | `EagerRouteMatcher`     | —                   | Routes whose `$component` is imported statically even when `lazy` is on (e.g. `['/(app)', '/']`)      |
| `mdx`      | `boolean \| MdxOptions` | `false`             | Adds `md`/`mdx` to the scanned extensions and compiles them with Satteri; see the [MDX guide](mdx.md) |
| `ssg`      | `boolean \| SsgOptions` | `false`             | `true` enables all defaults; see [SSG options](#ssg-options)                                          |
| `router`   | `BaseFileSystemRouter`  | —                   | Escape hatch: replaces the built-in router and disables `pagesDir`/`ignore`                           |

Scanned extensions default to `js`, `jsx`, `ts`, `tsx` (plus `md`, `mdx` when
`mdx` is enabled). Route modules with other extensions cannot be split into
per-export chunks: a warning is logged and the whole module is delivered.

### Option types

```ts
interface PagesDirConfig {
  dir: string // resolved against the Vite root when relative
  extensions?: string[] // overrides the scanned extensions for this dir
  ignore?: readonly string[] // overrides the top-level `ignore` for this dir
}

type PagesDirOption = string | PagesDirConfig | ReadonlyArray<string | PagesDirConfig>

// Manifest paths ('/(app)/about') or group-stripped paths ('/about'),
// or a predicate over each manifest entry.
type EagerRouteMatcher = ReadonlyArray<string> | ((route: Readonly<RouteManifestEntry>) => boolean)

type Promisable<T> = T | Promise<T>
```

`FileRouterPluginOption<TData>` is the options object of `fileRouter()` (the
table above). `TData` types `MdxLoadContext.data`.

### File-system routers

A router scans a directory into a flat manifest of `RouteManifestEntry`
objects (`{ path, page?, server?, $component?, $$route?, ... }`) and keeps it
updated from file events. Manifest paths use the neutral pattern language:
`:param`, `:param?`, `*rest`, and retained `(group)` segments.

| Export                      | Signature                                                          | Notes                                                                                                             |
| --------------------------- | ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| `BaseFileSystemRouter`      | `new (config: FileSystemRouterConfig)`                             | Base class: `getRoutes()`, `toPath(src)`, `toRoute(src)`, `isRoute(src)`, `relativePath(src)`, `on('reload', cb)` |
| `PageFileSystemRouter`      | `new (config: PageFileSystemRouterConfig)`                         | Pages = modules with a default export; `route` export → `$$route`; optional HTTP handler refs                     |
| `DefaultFileSystemRouter`   | `new (config: DefaultFileSystemRouterConfig)`                      | The built-in filename convention (see [Convention](#convention)) + `ignore` globs + MDX `$$route` refs            |
| `CompositeFileSystemRouter` | `new (children: ReadonlyArray<BaseFileSystemRouter>)`              | Combines routers; each file is handled by the first child whose `isRoute` matches                                 |
| `routePathFromFile`         | `(routeFile: string) => string \| undefined`                       | The convention's mapping: `'/blog/[id]'` → `'/(app)/blog/:id'`; `undefined` skips the file                        |
| `createGlobMatcher`         | `(globs: ReadonlyArray<string>) => (src: string) => boolean`       | picomatch matcher used for `ignore`                                                                               |
| `cleanPath`                 | `(src: string, config: FileSystemRouterConfig) => string`          | Strips `config.dir` and a known extension: `'<dir>/blog/[id].tsx'` → `'/blog/[id]'`                               |
| `buildRouteTree`            | `(entries: ReadonlyArray<RouteManifestEntry>) => RouteTreeEntry[]` | Nests a flat manifest by path prefix and strips `(group)` segments from `path` (keeps them in `id`)               |

```ts
interface DefaultFileSystemRouterConfig {
  dir: string // resolved against process.cwd() at construction
  extensions: string[] // without the dot
  ignore?: readonly string[] // globs relative to `dir`
  toPath?: (routeFile: string, config) => string | undefined // replaces the filename convention
  toRoute?: (src: string, router) => RouteManifestEntry | undefined // replaces module analysis
  components?: boolean // emit `$component` refs (default true)
  httpMethods?: boolean | readonly string[] // emit `$GET`/`$POST`/... refs (default false)
  serverComponents?: boolean // recognize `"use server"` default exports (default false)
}
```

`PageFileSystemRouterConfig` is the same without `ignore`; `FileSystemRouterConfig`
has only `dir`, `extensions`, `toPath`, and `toRoute`.

Routers built from `pagesDir` get their `dir` re-resolved against the Vite root.
A router passed through the `router` option is used as-is, so give it an
absolute `dir` and the extensions it should scan (including `md`/`mdx`).

When two files map to the same manifest path (`about.tsx` and
`about.index.tsx`, or a root `_app.tsx` and `_layout.tsx`), the
lexicographically smallest source path wins and a console warning lists the
ignored files. Removing the active file promotes the next one. Files in
different `(group)` directories have distinct manifest paths and are not
reported even when their URLs collide.

### Other plugin type exports

`SsgOptions`, `PrerenderRoutesSource` ([SSG options](#ssg-options)),
`MdxOptions`, `MdxJsxOptions`, `MdxHeading`, `MdxHeadingsOptions`,
`MdxLoadContext`, `MdxLoadExtension`, `MdxRouteDocument`, `MdxRouteInput`
([MDX guide](mdx.md)), and `RouteMetadata`, `RouteMetaTag`,
`RouteMetadataLink` ([below](#routemetadata)).

`MdxOptions<TData>` keys, plus Satteri's `MdxCompileOptions` except `jsx`:

| Key           | Type                                                                                                            | Notes                                                                                                           |
| ------------- | --------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `components`  | `string`                                                                                                        | `useMDXComponents()` module; auto-discovers `src/mdx-components.{tsx,ts,jsx,js}`                                |
| `jsx`         | `boolean \| MdxJsxOptions`                                                                                      | Emit native JSX for `@solidjs/vite-plugin` (`overrides` keeps listed tags overridable)                          |
| `headings`    | `boolean \| MdxHeadingsOptions`                                                                                 | `document.headings` (`{ depth, text, slug }[]`) + heading `id`s; `minDepth`, `maxDepth`, `slugify`, `injectIds` |
| `extendRoute` | `(document: MdxRouteInput, context: MdxLoadContext<TData>) => Promisable<Partial<MdxRouteConfig> \| undefined>` | Lightweight route-config hook; no full MDX compile                                                              |
| `extendLoad`  | `(document: MdxRouteDocument, context: MdxLoadContext<TData>) => Promisable<MdxLoadExtension \| undefined>`     | Wraps the generated component module (`imports`, `mdxContent`, `routeConfig`)                                   |

Frontmatter and route config must be JSON-like plain data (plus `Date` and
`RegExp`); non-finite numbers and YAML types such as `!!binary`/`!!set` fail
the build with the key path. Fences accept a BOM and trailing whitespace.
`.md`/`.mdx` imports with a query (`?raw`, `?url`, ...) are left to Vite. See
the [MDX guide](mdx.md#module-shape) for details.

## Runtime — `solid-file-router`

### Router

| Export              | Signature                                       | Notes                                                                                                          |
| ------------------- | ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `createFileRouter`  | `(options?: FileRouterOptions) => FileRouter`   | Adapts `pageRoutes` and calls `createRouter`; the result is the `<Router>` component                           |
| `FileRouterOptions` | interface                                       | `routes?: ReadonlyArray<FileRouteTreeEntry>` (default `pageRoutes`), `router?` (below)                         |
| `FileRouter`        | interface                                       | Router component + `paths`, `fileRoutes`, `routeInfo`, `routeMetadata`, `routes`, `config`, `match`, `keysFor` |
| `FileRoutePaths`    | `RoutePaths<FileRoutesFrom<typeof pageRoutes>>` | Type of `Router.paths`; `any` until `src/routes.d.ts` is generated                                             |

`FileRouterOptions.router` is the `createRouter` config passed through
(`base`, `preloadLinks`, ...); its `routes` are always replaced by the adapted
tree.

`FileRouter` members:

| Member          | Type                            | Notes                                                                     |
| --------------- | ------------------------------- | ------------------------------------------------------------------------- |
| `paths`         | `FileRoutePaths`                | Typed path builders — `Router.paths.blog('1')` returns a `TypedPath` node |
| `fileRoutes`    | `RouteEntry[]`                  | The adapted route-definition tree passed to `createRouter`                |
| `routeInfo`     | `Record<string, RouteInfo>`     | Every route's `info`, keyed by group-stripped path                        |
| `routeMetadata` | `Record<string, RouteMetadata>` | Every route's effective (inherited + merged) `metadata`, same keys        |

`paths` nodes: call a param node with the param values; call a route end with
no arguments for the string, or with `(search, hash?)`. A param node that ends
the path also accepts `(...params, search, hash?)` directly.

### Route data readers

| Export                | Signature                                                                                | Notes                                                                                     |
| --------------------- | ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `useRouteInfo`        | `() => Readonly<Record<string, RouteInfo>>`                                              | Reads the enclosing `<Router>`; falls back to `getRouteInfo()` outside it                 |
| `useRouteMetadata`    | `() => Readonly<Record<string, RouteMetadata>>`                                          | Same for metadata                                                                         |
| `getRouteInfo`        | `() => Readonly<Record<string, RouteInfo>>`                                              | No context needed: the last `createFileRouter()`'s data, else collected from `pageRoutes` |
| `getRouteMetadata`    | `() => Readonly<Record<string, RouteMetadata>>`                                          | Same for metadata                                                                         |
| `collectRouteMeta`    | `(entries: ReadonlyArray<RouteEntry>) => RouteMetaCollection`                            | Collects `info`/`metadata` from a route-definition tree without wrapping components       |
| `RouteMetaCollection` | `{ routeInfo: Record<string, RouteInfo>; routeMetadata: Record<string, RouteMetadata> }` |                                                                                           |

The readers let route modules use route data without importing the app's
`Router` (which imports the route modules). Draft routes are excluded in
production.

### Route modules

| Export                                               | Signature                                                                            | Notes                                                                 |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------ | --------------------------------------------------------------------- |
| `defineRoute`                                        | `<T>(config: RouteConfig<T>) => RouteConfig<T>`                                      | Identity helper for the `route` export                                |
| `definePage`                                         | `<T>(component: Component<RouteSectionProps<T>>) => Component<RouteSectionProps<T>>` | Identity helper for the default export                                |
| `RouteConfig<T>`                                     | `SfrRouteConfig<T> & { preload?, info?: RouteInfo, matchFilters?, [key]: unknown }`  | Official `route` keys + extension keys                                |
| `SfrRouteConfig<T>`                                  | interface                                                                            | Extension keys only ([below](#route-config-keys))                     |
| `RouteInfo`                                          | interface (empty)                                                                    | `route.info` shape — augment via `declare module 'solid-file-router'` |
| `ErrorComponentProps`                                | `{ error: unknown; reset: VoidFunction }`                                            | `errorComponent` props                                                |
| `RouteMetadata`, `RouteMetaTag`, `RouteMetadataLink` | types                                                                                | Declarative head config                                               |

### Adapter and SSG helpers

| Export            | Signature                                                                                                  | Notes                                                                                      |
| ----------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `adaptFileRoutes` | `(entries: ReadonlyArray<RouteEntry>) => { routes: RouteEntry[]; routeInfo; routeMetadata }`               | Boundary/inheritance/`useHead`/draft adapter over `fileRoutes()` output                    |
| `RouteEntry`      | type                                                                                                       | Route-definition entry: `path`, `component`, `children`, extension keys, ...               |
| `staticPathsOf`   | `(manifestPaths: ReadonlyArray<string>) => string[]`                                                       | Sorted, de-duplicated group-stripped paths without `:param`/`*splat` segments              |
| `announceRoutes`  | `(extraPaths?: ReadonlyArray<string>, options?: { header?: string }) => boolean`                           | Server render only: puts static manifest paths + `extraPaths` on the crawler's hint header |
| `announcePages`   | `(request: Request, headers: Headers, paths: readonly string[], options?: { header?: string }) => boolean` | Re-export of `prerender-crawler/announce` for custom handlers                              |

`announceRoutes` returns `false` (and does nothing) on the client, outside a
request event, after the response is committed, or when the request is not
the crawler's.

### Route config keys

Official `route` keys (`preload`, `info`, `matchFilters`, `search`, ...) pass
through to `@solidjs/router`. Extension keys (`SfrRouteConfig`):

| Key                | Type                                                                    | Notes                                                           |
| ------------------ | ----------------------------------------------------------------------- | --------------------------------------------------------------- |
| `loadingComponent` | `Component<RouteSectionProps<T>>`                                       | `Loading` fallback; inherits                                    |
| `errorComponent`   | `Component<ErrorComponentProps>`                                        | `Errored` fallback; `props.error` is the thrown value; inherits |
| `inherit`          | `boolean \| { loading?: boolean; error?: boolean; metadata?: boolean }` | `false` blocks all inheritance; per-key `false` blocks one      |
| `metadata`         | `RouteMetadata`                                                         | `useHead` tags; merged with ancestors' metadata                 |
| `draft`            | `boolean`                                                               | Dev-only route; removed with its subtree in production          |

Without an `errorComponent` (own or inherited), errors are logged in
development and render nothing.

`info` is typed by the augmentable `RouteInfo` interface:

```ts
declare module 'solid-file-router' {
  interface RouteInfo {
    title: string
    order?: number
  }
}
```

### `RouteMetadata`

```ts
interface RouteMetadata {
  title?: string
  description?: string
  canonical?: string
  meta?: Array<RouteMetaTag> // { name?: string; property?: string; content: string }
  links?: Array<RouteMetadataLink> // { rel: string; href: string }
}
```

Head tag keys: `title` → `'title'`, `description` → `'name:description'`,
`canonical` → `'rel:canonical'`, `meta` → `'name:<name>'`/`'property:<property>'`,
`links` → `'rel:canonical'` for `rel: 'canonical'`, otherwise `'rel:<rel>:<href>'`.

Inheritance merges parent → child unless blocked by `inherit`: child
`title`/`description`/`canonical` override, child `meta` replaces parent tags
with the same `name`/`property`, and `links` de-duplicate by the key above.
`useHead` runs only on routes that declare their own `metadata` (with the
merged value); ancestors register their own tags.

## Generated route types — `src/routes.d.ts`

Written on dev/build start and whenever the manifest changes (`output`
option). It references `solid-file-router/client` and augments its
`FileRoutesRegister` interface with the literal manifest:

```ts
/// <reference types="solid-file-router/client" />

declare module 'virtual:routes' {
  interface FileRoutesRegister {
    routes: readonly [/* flat entries */]
    pageRoutes: readonly [/* nested entries */]
  }
}
```

Include the file in your TypeScript program (for example `"include": ["src"]`).
Until it exists, `virtual:routes` falls back to generic entry arrays and
`Router.paths` is `any`. Do not edit it by hand.

## Virtual module — `virtual:routes`

```ts
import routes, { pageRoutes } from 'virtual:routes'
```

- **default** — flat manifest entries (`path`, `page`, `server`, `$component`,
  `$$route`, and `$GET`/`$POST`/... handler refs on server environments)
- **`pageRoutes`** — page entries nested by path; pass to `fileRoutes()` from
  `@solidjs/router/fs`

`$component` refs are lazy (`{ src, import() }`) unless `lazy: false`, `eager`,
or a server component makes them eager (`{ src, require() }`). `$$route` refs
are always eager. `solid-file-router/client` declares the module, the
`FileRouteEntry`/`FileRouteTreeEntry`/`FileRouteLazyRef`/`FileRouteEagerRef`/
`FileRoutesRegister` types, and `*.md`/`*.mdx` modules.

## Export picking

Each route module is split per consumer with `?pick=` queries: the manifest
imports only the `route` export (`$$route`, eager) and the lazy `$component`
chunk gets the default export and the remaining local exports. Unused code
and imports are removed from each pick.

- Supported for `js`, `jsx`, `ts`, `tsx`, `mjs`, `cjs`, `mts`, `cts`. Other
  script extensions are imported whole (a one-time warning is logged);
  `md`/`mdx` are handled by the MDX plugin.
- The `route` pick and the component pick are **separate module instances** —
  module-level state is not shared between them.
- A top-level statement whose only consumer is dropped is removed too:
  `const x = sideEffect()` used only by the component does not run in the
  `route` chunk. Put side effects that must run in an imported module.
- Always kept, with their imports: `export *`, `enum`, `namespace`,
  `import x = require()`, property assignments such as `Page.x = 1` (which
  keep the default export and its imports), and nested destructuring exports.
- A destructured export (`export const { GET, POST } = server`) is dropped
  when none of its names is picked and kept whole when some are.
- Side-effect style imports (`.css`, `.less`, `.sass`, `.scss`, `.styl`,
  `.stylus`, `.pcss`, `.postcss`, `.sss`) are dropped from picks without `$css`.

## MDX runtime — `solid-file-router/mdx`

| Export                                                               | Notes                                                         |
| -------------------------------------------------------------------- | ------------------------------------------------------------- |
| `resolveMdxComponents`                                               | Converts string tag entries to cached `dynamic()` components  |
| `jsx`, `jsxs`, `jsxDEV`, `Fragment`                                  | Automatic jsx-runtime for Satteri output (`dynamic()`-backed) |
| `MDXComponent`, `MDXComponents`, `MDXContentProps`, `MdxRouteConfig` | types                                                         |

Subpath aliases `solid-file-router/mdx/jsx-runtime` and
`solid-file-router/mdx/jsx-dev-runtime` map to the same module.

## API routes — `solid-file-router/api`

Serves HTTP handler exports (`export function GET(event) {}`) of route modules.
Handler refs are only emitted when the router is created with `httpMethods`,
and they are stripped from client environments:

```ts
// vite.config.ts
import { fileURLToPath } from 'node:url'

import { DefaultFileSystemRouter, fileRouter } from 'solid-file-router/plugin'

fileRouter({
  router: new DefaultFileSystemRouter({
    dir: fileURLToPath(new URL('./src/pages', import.meta.url)),
    extensions: ['js', 'jsx', 'ts', 'tsx'],
    httpMethods: true, // or a subset: ['GET', 'POST']
  }),
})
```

```ts
import { createAPIHandler } from 'solid-file-router/api'
// server code
import routes from 'virtual:routes'

const api = createAPIHandler(routes)
const response = await api(event, () => renderPage(event.request))
```

| Export              | Signature                                                                                                                                                                                              | Notes                                                                          |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| `createAPIHandler`  | `(routes: ReadonlyArray<FileRouteHandlers>, options?: APIHandlerOptions) => (input: Request \| { request: Request }, next: (request?: Request) => Response \| Promise<Response>) => Promise<Response>` | Fetch-style middleware; calls `next()` when no handler matches                 |
| `createAPIMatcher`  | `(routes: ReadonlyArray<FileRouteHandlers>) => (path: string, method: string) => APIMatch \| undefined`                                                                                                | radix3 matcher over handler-carrying entries                                   |
| `stripPathBase`     | `(path: string, base: string) => string`                                                                                                                                                               | `stripPathBase('/app/x', '/app')` → `'/x'`; other paths are returned unchanged |
| `createRadixRouter` | radix3 `createRouter`                                                                                                                                                                                  | Re-export; `RadixRouter` is its type                                           |

```ts
interface APIEvent {
  request: Request
  params?: Record<string, string>
  [key: string]: unknown
}
type APIHandler = (event: APIEvent) => unknown
type APIHandlerRef =
  | { import: () => Promise<Record<string, APIHandler>> }
  | { require: () => Record<string, APIHandler> }
interface APIMatch {
  handler: APIHandlerRef
  params?: Record<string, string>
  isPage: boolean // the module also renders a page at this path
}
interface APIHandlerOptions {
  base?: string // stripped from the URL before matching; default '/'
  getEvent?: () => APIEvent
}
// A manifest entry: `path`, `page?`, `$component?`, `$GET?`, `$POST?`, ...
interface FileRouteHandlers {
  path: string
  [key: string]: unknown
}
```

Behavior:

- `HEAD` falls back to the `GET` handler.
- The event is `getEvent()` when given, else `input` when it is an event
  object, else the ambient Solid request event; `event.params` is set from the
  match. Passing a bare `Request` without either throws.
- Return values: a `Response` is returned as-is, a string becomes a text
  response, anything else (except `undefined`) is sent with `Response.json`.
- Returning `undefined`: `GET`/`HEAD` continue to `next()` when the module is
  also a page, else respond 404; other methods throw.
- Building the matcher throws on optional params (`:id?`) and on two handler
  modules for the same URL.

## Convention

One built-in convention — `DefaultFileSystemRouter`. Every path is nested
under the `/(app)` group so `_app` wraps all routes:

| File                       | Manifest path             | URL                 |
| -------------------------- | ------------------------- | ------------------- |
| `_app.tsx` / `_layout.tsx` | `/(app)`                  | root layout         |
| `index.tsx`                | `/(app)/`                 | `/`                 |
| `about.tsx`                | `/(app)/about`            | `/about`            |
| `blog/_layout.tsx`         | `/(app)/blog`             | layout of `/blog/*` |
| `blog/index.tsx`           | `/(app)/blog/`            | `/blog/`            |
| `blog/[id].tsx`            | `/(app)/blog/:id`         | `/blog/:id`         |
| `blog/-[id].tsx`           | `/(app)/blog/:id?`        | `/blog/:id?`        |
| `docs/-[lang]/index.tsx`   | `/(app)/docs/:lang?/`     | `/docs/:lang?/`     |
| `blog/[...all].tsx`        | `/(app)/blog/*all`        | `/blog/*all`        |
| `(auth)/login.tsx`         | `/(app)/(auth)/login`     | `/login`            |
| `account.settings.tsx`     | `/(app)/account/settings` | `/account/settings` |
| `foo.index.tsx`            | `/(app)/foo`              | `/foo`              |
| `404.tsx`                  | `/(app)/*404`             | unmatched paths     |
| `_x.tsx`, `x/_y/index.tsx` | —                         | not routes          |

`-[...x]` is the same splat as `[...x]`. A `-literal` segment has no optional
equivalent and is emitted as the plain literal.

To customize scanning (different filename rules, `toPath`/`toRoute`), pass your
own router — see [File-system routers](#file-system-routers). For example, only
treat `*.page.tsx` files as routes while keeping the built-in mapping:

```ts
import { fileURLToPath } from 'node:url'

import { DefaultFileSystemRouter, fileRouter, routePathFromFile } from 'solid-file-router/plugin'

fileRouter({
  router: new DefaultFileSystemRouter({
    dir: fileURLToPath(new URL('./src/pages', import.meta.url)),
    extensions: ['tsx'],
    // `routeFile` is relative to `dir`, extension stripped: '/blog/[id].page'
    toPath: (routeFile) =>
      routeFile.endsWith('.page') ? routePathFromFile(routeFile.slice(0, -5)) : undefined,
  }),
})
```

## SSG options

`ssg: true` uses every default. `SsgOptions`:

| Key           | Type                      | Default                        | Notes                                                                                                               |
| ------------- | ------------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| `enable`      | `boolean \| 'build-only'` | `true`                         | `'build-only'` leaves `vite preview` untouched; `false` disables SSG                                                |
| `routes`      | `PrerenderRoutesSource`   | all static manifest routes     | `string[]` or `(staticRoutes) => string[] \| Promise<string[]>`                                                     |
| `concurrency` | `number`                  | `4`                            |                                                                                                                     |
| `outDir`      | `string`                  | `'dist/client'`                | Resolved against the Vite root                                                                                      |
| `serverEntry` | `string`                  | `<outDir>/../server/server.js` | Built JS module (resolved against the Vite root) exporting `handleRequest(request)` or default `{ fetch(request) }` |

```ts
type PrerenderRoutesSource =
  | ReadonlyArray<string>
  | ((routes: ReadonlyArray<string>) => ReadonlyArray<string> | Promise<ReadonlyArray<string>>)
```

All other `prerender-crawler` engine options pass through: `crawlLinks`
(default `true` — linked pages, including dynamic ones, are discovered and
rendered too), `retries`, `retryDelay`, `interval`, `failOnError`, `emitPages`,
`integrations` (`sitemap()`, `redirects()`, `report()`), `keepQuery`,
`redirectStubs`, `mode`, `buildId`, `hintHeader`, `origin`, `onRendered`.
`autoSubfolderIndex` is fixed to `false`: `/` → `index.html`, `/x` and `/x/` →
`x.html`. See the [SSG guide](ssg.md).
