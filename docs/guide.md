# Guide

Routes, layouts, data, navigation, and metadata on the Solid 2 official stack.

## File conventions

Route files live under `pagesDir` (`src/pages` by default). The built-in
convention maps filenames to paths:

| File                          | Path                               |
| ----------------------------- | ---------------------------------- |
| `_app.tsx`                    | root layout                        |
| `index.tsx`                   | `/`                                |
| `about.tsx`                   | `/about`                           |
| `blog/index.tsx`              | `/blog/`                           |
| `blog/_layout.tsx`            | layout wrapping `/blog/*`          |
| `blog/[id].tsx`               | `/blog/:id`                        |
| `blog/-[id].tsx`              | `/blog/:id?` (optional param)      |
| `blog/[...all].tsx`           | `/blog/*all` (splat)               |
| `docs/-[lang]/index.tsx`      | `/docs/:lang?/`                    |
| `(auth)/login.tsx`            | `/login` (group stripped from URL) |
| `account.settings.tsx`        | `/account/settings`                |
| `foo.index.tsx`               | `/foo`                             |
| `404.tsx`                     | `*404` catch-all                   |
| `_util.tsx`, `x/_y/index.tsx` | not routes (`_`-prefixed)          |

`(group)` directories and the root `/(app)` group appear in manifest paths
(`/(app)/(auth)/login`) and are stripped from URLs by route-tree emission.
Layouts and `_app` nest children through `props.children`. `-[...x]` is the
same splat as `[...x]`; a `-literal` segment is emitted as the plain literal.

Two files that resolve to the same path — `about.tsx` and `about.index.tsx`, or
a root `_app.tsx` and `_layout.tsx` — conflict: the lexicographically
smallest file path wins and a console warning lists the ignored files.
Deleting the active file promotes the next one.

Files that are not routes use a `_` prefix (`components/` is a normal
directory — rename it `_components/` or list it in `ignore`). `ignore`
globs match paths **relative to `pagesDir`**, with no built-in defaults:

```ts
fileRouter({ ignore: ['components/**', '**/*.test.tsx'] })
```

Scanned extensions are `js`, `jsx`, `ts`, `tsx` (plus `md`, `mdx` with
`mdx: true`). To combine route trees, pass several directories:

```ts
fileRouter({
  pagesDir: ['src/pages', { dir: 'content', extensions: ['md', 'mdx'], ignore: ['drafts/**'] }],
  mdx: true,
})
```

For a fully custom scan (different filename rules, `toPath`/`toRoute`), pass a
router instance — it replaces the built-in one and disables `pagesDir` and
`ignore`. Its `dir` is not re-resolved against the Vite root, so pass an
absolute path:

```ts
import { fileURLToPath } from 'node:url'

import { DefaultFileSystemRouter, fileRouter } from 'solid-file-router/plugin'

fileRouter({
  router: new DefaultFileSystemRouter({
    dir: fileURLToPath(new URL('./src/pages', import.meta.url)),
    extensions: ['tsx'],
  }),
})
```

See [File-system routers](reference.md#file-system-routers) for the router
classes and their config.

## Route modules

A route module uses a `route` export for config and a default export for the
component:

```tsx
// src/pages/blog/[id].tsx
import { definePage, defineRoute } from 'solid-file-router'

export const route = defineRoute({
  info: { title: 'Post' },
  matchFilters: { id: /^\d+$/ },
})

export default definePage((props) => <article>Post {props.params.id}</article>)
```

`defineRoute` and `definePage` are identity helpers — they add typing without
wrapping. The scanner only checks that the exports exist, so the helpers do
not affect extraction.

The `route` export and the component are loaded as separate picks of the
module (the component is code-split), so module-level state is not shared
between them. See [Export picking](reference.md#export-picking).

### Official `route` keys

`preload`, `info`, `matchFilters`, `search`, and other upstream
`FileRouteConfig` keys pass straight through to `@solidjs/router`.

### Extension keys

| Key                | Type                                                                    | Effect                                          |
| ------------------ | ----------------------------------------------------------------------- | ----------------------------------------------- |
| `loadingComponent` | `Component<RouteSectionProps>`                                          | `Loading` fallback                              |
| `errorComponent`   | `Component<ErrorComponentProps>`                                        | `Errored` fallback, receives `{ error, reset }` |
| `inherit`          | `boolean \| { loading?: boolean; error?: boolean; metadata?: boolean }` | block inheritance                               |
| `metadata`         | `RouteMetadata`                                                         | declarative head tags via `useHead`             |
| `draft`            | `boolean`                                                               | route only exists in development                |

## Layouts and inheritance

`loadingComponent`/`errorComponent` cascade `_app.tsx` → `_layout.tsx` → page:

```tsx
// src/pages/_app.tsx
import { definePage } from 'solid-file-router'
import type { ErrorComponentProps } from 'solid-file-router'

export const route = {
  loadingComponent: () => <div>Loading…</div>,
  errorComponent: Catch,
}

function Catch(props: ErrorComponentProps) {
  return (
    <div>
      <code>{String(props.error)}</code>
      <button onClick={() => props.reset()}>retry</button>
    </div>
  )
}

export default definePage((props) => <div>{props.children}</div>)
```

`metadata` is inherited too and merged with the route's own (see
[Metadata](#metadata)). `inherit: false` blocks all three; `{ loading: false }`,
`{ error: false }`, or `{ metadata: false }` blocks one. Without an
`errorComponent`, errors are logged in development.

## Navigation

Use plain `<a>` elements (the router intercepts internal links) and the typed
`Router.paths` builders:

```tsx
import { useNavigate } from '@solidjs/router'

const Router = createFileRouter()

// inside a component rendered by <Router>
const navigate = useNavigate()
navigate(Router.paths.blog('1')) // -> /blog/1
Router.paths.blog('1')() // '/blog/1' — the string, for href building
Router.paths.blog('1')({ tab: 'comments' }, 'top') // '/blog/1?tab=comments#top'
```

`Router.paths` is typed from the generated `src/routes.d.ts` (`FileRoutePaths`):
segments, param names, and optional params come from your route files.
Until the file has been generated by a dev or build run (or when it is not part
of your TypeScript program), `paths` is typed `any`.

`404.tsx` handles unmatched routes; a `draft: true` route exists in dev only
and is removed (with its subtree) from production builds.

## Metadata

`route.metadata` renders `useHead` tags while the route is active:

```ts
export const route = {
  metadata: {
    title: 'Page title',
    description: 'Meta description',
    canonical: '/about',
    meta: [{ property: 'og:type', content: 'website' }],
    links: [{ rel: 'alternate', href: '/feed.xml' }],
  },
}
```

A route's metadata is merged over its ancestors': child `title`/`description`/
`canonical` win, `meta` tags replace parent tags with the same `name` or
`property`, and `links` are de-duplicated.

`Router.routeInfo` and `Router.routeMetadata` collect every route's `info` /
effective `metadata` keyed by group-stripped path. Inside route modules,
avoid importing the app's `Router` (a circular import) and use the readers:

```tsx
import { useRouteInfo } from 'solid-file-router'

function Nav() {
  const info = useRouteInfo() // e.g. info['/blog/:id']?.title
  // ...
}
```

`useRouteInfo()`/`useRouteMetadata()` read the enclosing `<Router>`;
`getRouteInfo()`/`getRouteMetadata()` work outside components. Type `info`
once by augmenting `RouteInfo`:

```ts
declare module 'solid-file-router' {
  interface RouteInfo {
    title: string
    order?: number
  }
}
```

## SSG / SSR

See [ssg.md](ssg.md) for `solid({ start: true, ssr: true })` + `fileRouter({ ssg: true })`.
