# API & Plugin Reference

Complete public API for `solid-file-router`: plugin options, custom filesystem
routers, runtime exports, `RouteMetadata`, `virtual:routes`, export picking, and
HTTP API routes.

## Package Entry Points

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
| `mdx`      | `boolean \| MdxOptions` | `false`             | Adds `md`/`mdx` to scanned extensions and compiles them with Satteri; see [mdx.md](mdx.md)            |
| `ssg`      | `boolean \| SsgOptions` | `false`             | `true` enables all defaults; see [ssg.md](ssg.md)                                                     |
| `router`   | `BaseFileSystemRouter`  | —                   | Escape hatch: replaces the built-in router and disables `pagesDir`/`ignore`                           |

### Multiple `pagesDir` and `eager`

```ts
fileRouter({
  pagesDir: ['src/pages', { dir: 'content', extensions: ['md', 'mdx'], ignore: ['drafts/**'] }],
  mdx: true,
  ignore: ['**/*.test.tsx'],
  eager: ['/(app)', '/'],
})
```

```ts
interface PagesDirConfig {
  dir: string // resolved against the Vite root when relative
  extensions?: string[] // overrides scanned extensions for this dir
  ignore?: readonly string[] // overrides top-level `ignore` for this dir
}

type PagesDirOption = string | PagesDirConfig | ReadonlyArray<string | PagesDirConfig>

// Manifest paths ('/(app)/about') or group-stripped paths ('/about'),
// or a predicate over each manifest entry.
type EagerRouteMatcher = ReadonlyArray<string> | ((route: Readonly<RouteManifestEntry>) => boolean)
```

### Custom File-System Routers

Pass a custom router via `fileRouter({ router })` to override filename rules or
enable HTTP handlers. Routers passed through `router` are **not** re-resolved
against the Vite root, so pass an absolute `dir` and all extensions to scan:

```ts
import { fileURLToPath } from 'node:url'

import { DefaultFileSystemRouter, fileRouter, routePathFromFile } from 'solid-file-router/plugin'

fileRouter({
  router: new DefaultFileSystemRouter({
    dir: fileURLToPath(new URL('./src/pages', import.meta.url)),
    extensions: ['tsx'],
    // Only treat *.page.tsx as routes while keeping the built-in path mapping
    toPath: (routeFile) =>
      routeFile.endsWith('.page') ? routePathFromFile(routeFile.slice(0, -5)) : undefined,
  }),
})
```

Exported router utilities:

- `BaseFileSystemRouter` — base class (`getRoutes()`, `toPath(src)`, `toRoute(src)`, `isRoute(src)`, `relativePath(src)`, `on('reload', cb)`)
- `PageFileSystemRouter` — treats modules with a default export as pages (`route` → `$$route`), optional HTTP handler refs
- `DefaultFileSystemRouter` — built-in filename convention + `ignore` globs + MDX `$$route` refs
- `CompositeFileSystemRouter` — combines multiple routers; first matching `isRoute` wins
- `routePathFromFile(routeFile)` — built-in path mapper (`'/blog/[id]'` → `'/(app)/blog/:id'`, `undefined` skips)
- `createGlobMatcher(globs)` — picomatch matcher used for `ignore`
- `cleanPath(src, config)` — strips `config.dir` and extension
- `buildRouteTree(entries)` — nests a flat manifest by path prefix and strips `(group)` segments from `path`

```ts
interface DefaultFileSystemRouterConfig {
  dir: string // resolved against process.cwd() at construction
  extensions: string[] // without leading dot
  ignore?: readonly string[] // globs relative to `dir`
  toPath?: (routeFile: string, config) => string | undefined
  toRoute?: (src: string, router) => RouteManifestEntry | undefined
  components?: boolean // emit `$component` refs (default true)
  httpMethods?: boolean | readonly string[] // emit `$GET`/`$POST`/... refs (default false)
  serverComponents?: boolean // recognize `"use server"` default exports (default false)
}
```

## Runtime — `solid-file-router`

### `createFileRouter(options?)`

```ts
interface FileRouterOptions {
  routes?: ReadonlyArray<FileRouteTreeEntry> // defaults to `pageRoutes` from `virtual:routes`
  router?: Omit<RouterConfig, 'routes'> // passed through to `createRouter` (`base`, `preloadLinks`, ...)
}
```

Returned `FileRouter` is a `<Router>` component with attached properties:

| Member          | Type                            | Notes                                                                     |
| --------------- | ------------------------------- | ------------------------------------------------------------------------- |
| `paths`         | `FileRoutePaths`                | Typed path builders — `Router.paths.blog('1')` returns a `TypedPath` node |
| `fileRoutes`    | `RouteEntry[]`                  | Adapted route-definition tree passed to `createRouter`                    |
| `routeInfo`     | `Record<string, RouteInfo>`     | Every route's `info`, keyed by group-stripped path                        |
| `routeMetadata` | `Record<string, RouteMetadata>` | Every route's effective (inherited + merged) `metadata`, same keys        |

`paths` usage: call param nodes with param values; call the route end with `()`
for the string, or `(search, hash?)`. A param node that ends the path also
accepts `(...params, search, hash?)` directly.

### Route Data Readers

Use these inside route modules instead of importing the app's `Router` (avoids
circular imports). Draft routes are excluded in production.

| Export             | Signature                                                     | Notes                                                                    |
| ------------------ | ------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `useRouteInfo`     | `() => Readonly<Record<string, RouteInfo>>`                   | Reads enclosing `<Router>`; falls back to `getRouteInfo()` outside it    |
| `useRouteMetadata` | `() => Readonly<Record<string, RouteMetadata>>`               | Same for metadata                                                        |
| `getRouteInfo`     | `() => Readonly<Record<string, RouteInfo>>`                   | Works outside components: last `createFileRouter()` or `pageRoutes` data |
| `getRouteMetadata` | `() => Readonly<Record<string, RouteMetadata>>`               | Same for metadata                                                        |
| `collectRouteMeta` | `(entries: ReadonlyArray<RouteEntry>) => RouteMetaCollection` | Collects `info`/`metadata` without wrapping components                   |

### Route Helpers & Types

- `defineRoute<T>(config: RouteConfig<T>)` — identity helper for `export const route`
- `definePage<T>(component: Component<RouteSectionProps<T>>)` — identity helper for `export default`
- `RouteInfo` — empty augmentable interface (`declare module 'solid-file-router' { interface RouteInfo { ... } }`)
- `ErrorComponentProps` — `{ error: unknown; reset: VoidFunction }`
- `adaptFileRoutes(entries)` — lower-level boundary/inheritance/`useHead`/draft adapter
- `staticPathsOf(manifestPaths)` — sorted, de-duplicated group-stripped paths without `:param`/`*splat`
- `announceRoutes(extraPaths?, options?)` / `announcePages(...)` — SSG crawler route announcement (see [ssg.md](ssg.md))

### `RouteMetadata`

```ts
interface RouteMetadata {
  title?: string
  description?: string
  canonical?: string
  meta?: Array<{ name?: string; property?: string; content: string }>
  links?: Array<{ rel: string; href: string }>
}
```

Merging rules (parent → child, unless blocked by `inherit`):

- Child `title`, `description`, and `canonical` override parent values.
- Child `meta` entries replace parent entries with the same `name` or `property`.
- `links` de-duplicate by `'rel:canonical'` (for `rel: 'canonical'`) or `'rel:<rel>:<href>'`.
- Without an `errorComponent` (own or inherited), errors are logged in dev and render nothing.

## Generated Types & `virtual:routes`

`src/routes.d.ts` (configurable via `output`) augments `FileRoutesRegister` from
`solid-file-router/client`. Include it in `tsconfig.json` (e.g.
`"include": ["src"]`). Until generated, `Router.paths` falls back to `any`.

```ts
import routes, { pageRoutes } from 'virtual:routes'
```

- `default` (`routes`) — flat manifest entries (`path`, `page`, `server`, `$component`, `$$route`, and `$GET`/`$POST`/... on server environments)
- `pageRoutes` — nested page tree

## Export Picking Caveats

Each route module is split per consumer via `?pick=` queries: `$$route` loads
only `route` (eager), while `$component` loads the default export and local
exports (lazy unless `lazy: false` or matched by `eager`).

- Supported for `js`, `jsx`, `ts`, `tsx`, `mjs`, `cjs`, `mts`, `cts`.
- `route` and component picks are **separate module instances** — do not share
  mutable module-level state between them.
- Top-level statements only used by dropped exports are removed. Put side
  effects that must always run in an imported module.
- Side-effect style imports (`.css`, `.scss`, `.less`, etc.) are stripped from
  picks that do not request `$css`.

## HTTP API Routes — `solid-file-router/api`

Serve HTTP method exports (`export function GET(event) {}`, `POST`, etc.) from
route modules. Enable `httpMethods` on a custom router (handler refs are
stripped from client bundles automatically):

```ts
// vite.config.ts
import { fileURLToPath } from 'node:url'

import { DefaultFileSystemRouter, fileRouter } from 'solid-file-router/plugin'

fileRouter({
  router: new DefaultFileSystemRouter({
    dir: fileURLToPath(new URL('./src/pages', import.meta.url)),
    extensions: ['js', 'jsx', 'ts', 'tsx'],
    httpMethods: true, // or a subset like ['GET', 'POST']
  }),
})
```

```ts
// server entry
import { createAPIHandler } from 'solid-file-router/api'
import routes from 'virtual:routes'

const api = createAPIHandler(routes)
const response = await api(event, () => renderPage(event.request))
```

Exports:

- `createAPIHandler(routes, options?: { base?: string; getEvent?: () => APIEvent })` — Fetch-style middleware; calls `next()` when no handler matches
- `createAPIMatcher(routes)` — radix3 matcher returning `{ handler, params, isPage } | undefined`
- `stripPathBase(path, base)` — strips base prefix from path
- `createRadixRouter` — radix3 `createRouter` re-export

Handler behavior:

- `HEAD` falls back to `GET`.
- `event.params` is populated from the matched route.
- Return `Response` (sent as-is), `string` (text response), or JSON-serializable value (`Response.json`).
- Returning `undefined`: `GET`/`HEAD` fall through to `next()` if the module is also a page, else return 404; other methods throw.
- Matcher creation throws on optional params (`:id?`) or duplicate handler modules for the same URL.
