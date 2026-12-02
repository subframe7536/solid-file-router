# Migration to v1.0.0

solid-file-router v1 is a **thin preset over the official Solid 2 stack**. The
v0.7 route extraction, registry, and head/metadata machinery were replaced by
the official `@solidjs/router`, `@solidjs/web`, and `@solidjs/vite-plugin`
packages. This package still provides the filename conventions, inherited
loading/error components, declarative `metadata`, `draft` routes, MDX routes,
and SSG prerendering on top of them.

> Upgrading from a `1.0.0-beta` release? Jump to
> [1.0.0-beta.7 → 1.0.0](#100-beta7--100).

## Requirements

| Dependency             | Version |
| ---------------------- | ------- |
| `solid-js`             | `^2`    |
| `@solidjs/web`         | `^2`    |
| `@solidjs/router`      | `^2`    |
| `vite`                 | `^8`    |
| `@solidjs/vite-plugin` | `^3`    |

## Vite config

**Before**

```ts
import { fileRouter } from 'solid-file-router/plugin'
import solidPlugin from 'vite-plugin-solid'

export default defineConfig({
  plugins: [solidPlugin(), fileRouter({ mdx: true })],
})
```

**After**

```ts
import solid from '@solidjs/vite-plugin'
import { fileRouter } from 'solid-file-router/plugin'

export default defineConfig({
  plugins: [solid({ extensions: ['.jsx', '.tsx', '.mdx'] }), fileRouter({ mdx: true })],
})
```

### Option mapping

| v0.7                                                                                            | v1                                                                       |
| ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `pagesDir`                                                                                      | same                                                                     |
| `ignore`                                                                                        | **changed** — no built-in defaults; globs match relative to `pagesDir`   |
| `output`                                                                                        | same (generated `routes.d.ts`; format changed in 1.0.0, see below)       |
| `lazy`                                                                                          | same (`false` disables code splitting)                                   |
| `mdx`                                                                                           | same                                                                     |
| `ssg`                                                                                           | same shape, new implementation (below)                                   |
| `router`                                                                                        | escape hatch — takes a `BaseFileSystemRouter`, replaces the built-in one |
| —                                                                                               | **new** `eager` — opt routes out of lazy loading                         |
| `convention`, `routers`, `toPath`/`toRoute`, `moduleId`, `verboseLog`, `routeProviders`         | **removed**                                                              |
| `reloadOnChange`, `infoDts`, `inheritance`, `serverEntry` (top level), `renderTemplate`, `meta` | **removed**                                                              |

One built-in convention only — `DefaultFileSystemRouter`. For custom
filename rules, pass a router: `fileRouter({ router: new MyRouter(config) })`
(or subclass `DefaultFileSystemRouter` with `toPath`/`toRoute` overrides).
`ignore` was previously appended to `['**/components/**', '**/node_modules/**',
'**/dist/**']` — files under `components/` are now routes unless ignored or
`_`-prefixed.

`pagesDir` is resolved relative to the Vite **root**, not cwd.

## Route modules

**Before**

```tsx
export default createRoute({
  info: { title: 'Home' },
  matchFilters: { id: /^\d+$/ },
  loadingComponent: Loading,
  errorComponent: Catch,
  component: (props) => <div>{props.children}</div>,
})
```

**After**

```tsx
export const route = {
  info: { title: 'Home' },
  matchFilters: { id: /^\d+$/ },
  loadingComponent: Loading,
  errorComponent: Catch,
}

export default function Page(props: RouteSectionProps) {
  return <div>{props.children}</div>
}
```

`defineRoute(config)` and `definePage(component)` are identity helpers for
typing the two exports — they add `RouteSectionProps` typing to the default
export without `any`, and are safe with the scanner (it checks export
presence only, so wrapping does not affect extraction).

## Entry / mount

**Before**

```tsx
import { createClientEntry } from 'solid-file-router'
import { FileRouter } from 'virtual:routes'

createClientEntry(() => <FileRouter />, document.getElementById('root')!)
```

**After**

```tsx
import { render } from '@solidjs/web'
import { createFileRouter } from 'solid-file-router'

const Router = createFileRouter()
render(() => <Router>{(props) => <>{props.children}</>}</Router>, document.getElementById('root')!)
```

`createFileRouter` also exposes `Router.paths`, `Router.fileRoutes`,
`Router.routeInfo`, and `Router.routeMetadata` (keyed by group-stripped path).

Under `solid({ start: true })` no entry files are needed — provide `src/App.tsx`
that renders `createFileRouter()`.

## Navigation / paths

- `<A>` was removed upstream — use `<a>` (start intercepts internal links).
- `generatePath` is removed. Use `Router.paths` (typed from the generated
  `src/routes.d.ts`): `nav(Router.paths.blog('1'))` /
  `Router.paths.blog('1')()` for the string.
- `onMount` → `onSettled`, `mergeProps` → `merge`,
  `Suspense`/`ErrorBoundary` → `Loading`/`Errored` (Solid 2).
- `isServer`, `Dynamic`, `lazy`, JSX types now come from `@solidjs/web`.

## Filename conventions

`DefaultFileSystemRouter` reproduces the v0.7 filename table (`_app`/`_layout`/
`index`/`*404`/`-[x]` optional params/`[...x]` splats/`(group)`/dot
separators/private `_x`) — except `components/` is no longer ignored by default.

- `-[x]` emits an optional param (`blog/-[id].tsx` → `/blog/:id?`).
- `[...x]` and `-[...x]` emit the same `*x` splat.
- Difference: `-literal` optional literal segments have no equivalent in the
  router's pattern language and are emitted as the plain literal.

## Loading / error / metadata / draft

- `loadingComponent`/`errorComponent` still inherit down the tree, and
  `metadata` now inherits and merges as well; `inherit` blocks it (`false`, or
  `{ loading: false }`, `{ error: false }`, `{ metadata: false }`).
- They compile to real Solid 2 `Loading`/`Errored` boundaries. Without an
  `errorComponent` the error is re-logged in development (previous behavior).
- `metadata` now goes through `useHead` — the `<!--ssr-head-->` template marker
  and baseline `<script data-solid-file-router-head-default>` are gone.
- `draft: true` keeps the route in development and drops it (and its subtree)
  from production builds.
- `readRouteInfo`/`useCurrentMatches` removed — collect `info` via
  `Router.routeInfo` or official `useMatch`.

## SSG

`solid({ start: true, ssr: true })` + `fileRouter({ ssg: {} })`. The plugin
collects static manifest routes, calls the built `handleRequest`, and writes
`/` → `index.html`, `/x` and `/x/` → `x.html`, plus `404.html`.
`enable`, `concurrency` (default `4`), `routes`, `outDir`, and `serverEntry`
(a built JS handler module for non-start setups) are supported. HTML template/head markers are
removed — `<head>` content is owned by `useHead`.

## MDX

- `createRoute` in MDX frontmatter is replaced by top-level frontmatter keys
  (`draft`, `metadata`, `matchFilters`, `inherit`, `info`); compiled modules
  export `route` + `frontmatter` + default `MDXContent`.
- `mdxRouteProvider` was removed — `.md`/`.mdx` are first-class extensions of
  the convention router; MDX route configs are inlined into `virtual:routes`
  so the manifest never eagerly bundles the component.
- `MDXProvider` and `solid-file-router/mdx`'s runtime `useMDXComponents` context
  were removed — use the static `src/mdx-components.{tsx,ts,jsx,js}` file
  convention (or `mdx.components` / `props.components`) instead.
- `extendLoad` still works; `filter`/`pagesDir`/`transformPath` MDX options were
  removed (use plugin-level `ignore`/`pagesDir`, or a custom `router`).

## Removed / replaced API

| v0.7                                                              | v1                                                                 |
| ----------------------------------------------------------------- | ------------------------------------------------------------------ |
| `createRoute`                                                     | `export const route` + `defineRoute` + `definePage` default export |
| `generatePath`                                                    | `Router.paths`                                                     |
| `createClientEntry` / `createServerEntry`                         | `render` / start `App.tsx`                                         |
| `FileRouter` (virtual export)                                     | `createFileRouter()`                                               |
| `readRouteInfo` / `routeInfo` virtual export                      | `Router.routeInfo`                                                 |
| `RouteMetadataManager`, `__routeMetadataRoot__`, head markers     | `useHead`                                                          |
| `reloadOnChange`                                                  | built-in route HMR                                                 |
| `infoDts`                                                         | `declare module 'solid-file-router' { interface RouteInfo {...} }` |
| `routeProviders` / `mdxRouteProvider`                             | dynamic routes + `ssg.routes` / `crawlLinks` discovery             |
| `MDXProvider` / `useMDXComponents` (from `solid-file-router/mdx`) | static `src/mdx-components.{tsx,ts,jsx,js}` or `mdx.components`    |
| `inheritance` option                                              | per-route `inherit`                                                |
| `serverEntry` + `renderTemplate` (plugin)                         | `ssg.serverEntry` + start handler                                  |
| `route/path.ts` helpers                                           | `routePathFromFile` export                                         |
| `A` component                                                     | `<a>`                                                              |
| `createResource`                                                  | Solid 2 async signals / `query`                                    |

## 1.0.0-beta.7 → 1.0.0

Most changes are fixes; the items below can affect an upgrade.

- **Regenerate `src/routes.d.ts`.** The generated file now augments the
  `FileRoutesRegister` interface of `solid-file-router/client` instead of
  redeclaring `virtual:routes`. The old file conflicted with the client types,
  so its literal manifest types were silently ignored. Start the dev server or
  run a build once; the file is rewritten automatically.
- **`Router.paths` works and is typed.** It was `undefined` at runtime in the
  betas. It is now typed from the generated manifest (`FileRoutePaths`), so
  calls to routes that do not exist become type errors.
- **`createFileRouter({ routes })`** takes `ReadonlyArray<FileRouteTreeEntry>`
  instead of `typeof pageRoutes`.
- **Duplicate route files.** When two files map to the same manifest path
  (`about.tsx` + `about.index.tsx`, or a root `_app.tsx` + `_layout.tsx`),
  the lexicographically smallest path now wins and a warning lists the ignored
  files. Previously the last scanned file silently won.
- **SSG output for `/x/`.** `getPrerenderAssetFileName('/x/')` and the preview
  server now use `x.html`, matching what was always written; `vite preview`
  no longer returns 404 for `/x/`. The preview server also honors Vite's
  `base` and never serves files outside `outDir`.
- **`ssg.serverEntry`** is resolved against the Vite root (was the current
  working directory) and must be a built JavaScript module.
- **Export picking** now also covers `mjs`, `cjs`, `mts`, and `cts` route
  modules, removes unused destructured exports, TypeScript overloads, and all
  CSS-language side-effect imports from picks that do not need them. See
  [Export picking](reference.md#export-picking).
- **MDX.**
  - Frontmatter with a BOM or trailing whitespace after `---` is parsed
    (previously `draft`/`metadata` could be dropped from the manifest).
  - `.md`/`.mdx` imports with queries such as `?raw` or `?url` are no
    longer compiled.
  - The `*.md`/`*.mdx` module types use `MDXContentProps` and
    `MdxRouteConfig` from `solid-file-router/mdx`.
  - Frontmatter values that cannot be serialized (`.inf`, `!!binary`,
    `!!set`, ...) fail with the key path instead of producing broken code.
- **Releases.** Pre-releases are published under the `next` dist-tag;
  `latest` tracks stable versions.
