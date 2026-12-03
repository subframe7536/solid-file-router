# Migration to v1.0.0

`solid-file-router` v1 is a thin preset over the stable Solid 2 stack
(`solid-js@^2`, `@solidjs/web@^2`, `@solidjs/router@^2`, `vite@^8`,
`@solidjs/vite-plugin@^3`).

## Upgrading from v0.7

### Vite config

Replace `vite-plugin-solid` with `@solidjs/vite-plugin`:

```ts
import solid from '@solidjs/vite-plugin'
import { fileRouter } from 'solid-file-router/plugin'

export default defineConfig({
  plugins: [solid({ extensions: ['.jsx', '.tsx', '.mdx'] }), fileRouter({ mdx: true })],
})
```

### Plugin option changes

| v0.7                                                                                            | v1                                                                      |
| ----------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `pagesDir`                                                                                      | Same (resolved relative to Vite root, not cwd)                          |
| `ignore`                                                                                        | **Changed** — no built-in defaults; globs match relative to `pagesDir`  |
| `output`                                                                                        | Same (augments `FileRoutesRegister` instead of redeclaring module)      |
| `lazy`                                                                                          | Same (`false` disables code splitting)                                  |
| `mdx`                                                                                           | Same                                                                    |
| `ssg`                                                                                           | Same shape, new start-handler implementation                            |
| `router`                                                                                        | Escape hatch — takes a `BaseFileSystemRouter`, replaces built-in router |
| —                                                                                               | **New** `eager` — opt routes out of lazy loading                        |
| `convention`, `routers`, `toPath`/`toRoute`, `moduleId`, `verboseLog`, `routeProviders`         | **Removed**                                                             |
| `reloadOnChange`, `infoDts`, `inheritance`, `serverEntry` (top level), `renderTemplate`, `meta` | **Removed**                                                             |

> Important: `components/` is no longer ignored by default. Rename to
> `_components/` or add `ignore: ['components/**']`.

### Route modules

Replace `export default createRoute({ ..., component })` with separate `route`
and `default` exports:

```tsx
import { definePage, defineRoute } from 'solid-file-router'

export const route = defineRoute({
  info: { title: 'Home' },
  matchFilters: { id: /^\d+$/ },
  loadingComponent: Loading,
  errorComponent: Catch,
})

export default definePage((props) => <div>{props.children}</div>)
```

### App entry

Replace `createClientEntry` + `FileRouter` from `virtual:routes` with
`createFileRouter()` + `@solidjs/web`'s `render` (or `src/App.tsx` under
`solid({ start: true })`):

```tsx
import { render } from '@solidjs/web'
import { createFileRouter } from 'solid-file-router'

const Router = createFileRouter()
render(() => <Router>{(props) => <>{props.children}</>}</Router>, document.getElementById('root')!)
```

### API replacement table

| v0.7                                                              | v1                                                                 |
| ----------------------------------------------------------------- | ------------------------------------------------------------------ |
| `createRoute`                                                     | `export const route` + `defineRoute` + `definePage` default export |
| `generatePath`                                                    | `Router.paths` (`Router.paths.blog('1')()`)                        |
| `createClientEntry` / `createServerEntry`                         | `render` / start `src/App.tsx`                                     |
| `FileRouter` (virtual export)                                     | `createFileRouter()`                                               |
| `readRouteInfo` / `routeInfo` virtual export                      | `Router.routeInfo` / `useRouteInfo()` / `getRouteInfo()`           |
| `RouteMetadataManager`, `__routeMetadataRoot__`, head markers     | `useHead` via `route.metadata` (now inherits and merges)           |
| `reloadOnChange`                                                  | Built-in route HMR                                                 |
| `infoDts`                                                         | `declare module 'solid-file-router' { interface RouteInfo {...} }` |
| `routeProviders` / `mdxRouteProvider`                             | Dynamic routes + `ssg.routes` / `crawlLinks` / `announceRoutes()`  |
| `MDXProvider` / `useMDXComponents` (from `solid-file-router/mdx`) | Static `src/mdx-components.{tsx,ts,jsx,js}` or `mdx.components`    |
| `inheritance` option                                              | Per-route `inherit`                                                |
| `serverEntry` + `renderTemplate` (plugin)                         | `ssg.serverEntry` + start handler                                  |
| `route/path.ts` helpers                                           | `routePathFromFile` export                                         |
| `<A>` component                                                   | Plain `<a>`                                                        |
| `createResource` / `Suspense` / `ErrorBoundary`                   | Solid 2 async signals / `query` / `Loading` / `Errored`            |

### Filename & MDX differences

- `-literal` optional literal segments are emitted as plain literals.
- MDX route config uses top-level frontmatter keys (`draft`, `metadata`,
  `matchFilters`, `inherit`, `info`) instead of `createRoute`.
- `filter`, `pagesDir`, and `transformPath` MDX options were removed; use
  plugin-level `ignore`/`pagesDir` or a custom `router`.

## Upgrading from `1.0.0-beta.7` → `1.0.0`

- **Regenerate `src/routes.d.ts`**: now augments `FileRoutesRegister` instead of
  redeclaring `virtual:routes`. Run dev or build once to rewrite it.
- **`Router.paths`**: now works at runtime and is strictly typed via
  `FileRoutePaths`.
- **`createFileRouter({ routes })`**: takes `ReadonlyArray<FileRouteTreeEntry>`.
- **Duplicate route files**: lexicographically smallest path wins with a
  console warning (previously last scanned file silently won).
- **SSG `/x/` preview**: `/x/` now maps to `x.html`, respects Vite `base`, and
  never serves files outside `outDir`.
- **`ssg.serverEntry`**: resolved against the Vite root (previously cwd) and
  must be a built JS module.
- **Export picking**: covers `mjs`, `cjs`, `mts`, `cts`; strips unused
  destructured exports, TS overloads, and unused CSS side-effect imports.
- **MDX**: BOM and trailing whitespace on frontmatter fences are supported;
  `?raw`/`?url` imports are no longer compiled; unserializable frontmatter
  values fail with the offending key path.
