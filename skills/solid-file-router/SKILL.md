---
name: solid-file-router
description: >-
  Integrate, configure, and use solid-file-router (v1) in Solid 2 + Vite 8
  applications. Use when setting up file-based routing, layouts, route
  metadata, typed paths (Router.paths), draft routes, Markdown/MDX routes with
  Satteri, SSG prerendering, HTTP API routes, custom filesystem routers, or
  migrating from solid-file-router v0.7 / v1 betas.
---

# solid-file-router

Type-safe file-based routing for the Solid 2 stack (`solid-js@^2`,
`@solidjs/web@^2`, `@solidjs/router@^2`, `vite@^8`, `@solidjs/vite-plugin@^3`).

## Critical Rules

1. **Keep `@solidjs/vite-plugin` in `vite.config.ts`** — `fileRouter()` does not
   register it for you.
2. **Enable client types** — add `"types": ["solid-file-router/client"]` in
   `tsconfig.json` before importing `virtual:routes` or `.md`/`.mdx` files.
3. **Never hand-edit `src/routes.d.ts`** — it is auto-generated on dev/build and
   augments `FileRoutesRegister`. Include it in your TypeScript program.
4. **Use the right import subpaths**:
   - `solid-file-router` — runtime (`createFileRouter`, `defineRoute`,
     `definePage`, `useRouteInfo`, `useRouteMetadata`, `getRouteInfo`,
     `getRouteMetadata`, `announceRoutes`)
   - `solid-file-router/plugin` — Vite plugin (`fileRouter`, router classes)
   - `solid-file-router/mdx` — MDX types (`MDXComponents`, `MDXContentProps`,
     `MdxRouteConfig`)
   - `solid-file-router/api` — HTTP handler matching/dispatch
   - `solid-file-router/client` — ambient types for `virtual:routes`, `*.md`,
     `*.mdx`
5. **No default `ignore` globs** — `components/` inside `pagesDir` is scanned as
   routes unless prefixed with `_` (e.g. `_components/`) or listed in `ignore`.
6. **Separate module picks** — `export const route` and `export default` are
   loaded via separate `?pick=` chunks, so module-level state is not shared
   between them.
7. **Use `<a>`, not `<A>`** — `@solidjs/router` v2 intercepts internal `<a>`
   links directly.

## Install

```bash
pnpm add solid-file-router @solidjs/router @solidjs/web solid-js
pnpm add -D vite @solidjs/vite-plugin
# Optional: for Markdown/MDX routes and YAML frontmatter
pnpm add -D satteri yaml
```

## Minimal Setup

### 1. Vite config (`vite.config.ts`)

```ts
import solid from '@solidjs/vite-plugin'
import { fileRouter } from 'solid-file-router/plugin'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [solid(), fileRouter()],
})
```

### 2. TypeScript config (`tsconfig.json`)

```jsonc
{
  "compilerOptions": {
    "jsx": "preserve",
    "jsxImportSource": "@solidjs/web",
    "types": ["solid-file-router/client"],
  },
}
```

### 3. Page module (`src/pages/index.tsx`)

```tsx
import { definePage, defineRoute } from 'solid-file-router'

export const route = defineRoute({
  info: { title: 'Home' },
})

export default definePage(() => <h1>Hello</h1>)
```

### 4. App entry

For SPA (`src/index.tsx`):

```tsx
import { render } from '@solidjs/web'
import { createFileRouter } from 'solid-file-router'

const Router = createFileRouter()

render(() => <Router>{(props) => <>{props.children}</>}</Router>, document.getElementById('root')!)
```

For Solid Start / SSR / SSG (`src/App.tsx`):

```tsx
import { createFileRouter } from 'solid-file-router'

const Router = createFileRouter()

export default function App() {
  return <Router>{(props) => <>{props.children}</>}</Router>
}
```

## File Conventions

Route files live under `pagesDir` (`src/pages` by default). Scanned extensions
are `js`, `jsx`, `ts`, `tsx` (plus `md`, `mdx` with `mdx: true`).

| File                          | URL / Role                         |
| ----------------------------- | ---------------------------------- |
| `_app.tsx`                    | Root layout (optional)             |
| `index.tsx`                   | `/`                                |
| `about.tsx`                   | `/about`                           |
| `blog/index.tsx`              | `/blog/`                           |
| `blog/_layout.tsx`            | Layout wrapping `/blog/*`          |
| `blog/[id].tsx`               | `/blog/:id`                        |
| `blog/-[id].tsx`              | `/blog/:id?` (optional param)      |
| `blog/[...all].tsx`           | `/blog/*all` (splat)               |
| `docs/-[lang]/index.tsx`      | `/docs/:lang?/`                    |
| `(auth)/login.tsx`            | `/login` (group stripped from URL) |
| `account.settings.tsx`        | `/account/settings`                |
| `foo.index.tsx`               | `/foo`                             |
| `404.tsx`                     | `*404` catch-all                   |
| `_util.tsx`, `x/_y/index.tsx` | Ignored (`_`-prefixed)             |

- Layouts and `_app.tsx` render children via `props.children`.
- If two files resolve to the same manifest path (e.g. `about.tsx` and
  `about.index.tsx`), the lexicographically smallest file wins with a warning.
- `ignore` globs match paths relative to `pagesDir`:
  `fileRouter({ ignore: ['components/**', '**/*.test.tsx'] })`.

## Route Modules & Inheritance

Official `@solidjs/router` keys (`preload`, `info`, `matchFilters`, `search`,
...) pass straight through on `export const route`. Extension keys:

| Key                | Type                                                                    | Behavior                                             |
| ------------------ | ----------------------------------------------------------------------- | ---------------------------------------------------- |
| `loadingComponent` | `Component<RouteSectionProps>`                                          | `Loading` boundary fallback; inherits down the tree  |
| `errorComponent`   | `Component<ErrorComponentProps>`                                        | `Errored` fallback (`{ error, reset }`); inherits    |
| `inherit`          | `boolean \| { loading?: boolean; error?: boolean; metadata?: boolean }` | `false` blocks all or selected inheritance           |
| `metadata`         | `RouteMetadata`                                                         | Declarative head tags via `useHead`; inherits/merges |
| `draft`            | `boolean`                                                               | Exists in dev only; dropped (with subtree) in prod   |

`loadingComponent`, `errorComponent`, and `metadata` cascade
`_app.tsx` → `_layout.tsx` → page:

```tsx
// src/pages/_app.tsx
import { definePage, defineRoute } from 'solid-file-router'
import type { ErrorComponentProps } from 'solid-file-router'

export const route = defineRoute({
  loadingComponent: () => <div>Loading…</div>,
  errorComponent: Catch,
})

function Catch(props: ErrorComponentProps) {
  return (
    <div>
      <code>{String(props.error)}</code>
      <button onClick={() => props.reset()}>Retry</button>
    </div>
  )
}

export default definePage((props) => <div>{props.children}</div>)
```

## Navigation, Metadata & Typed Paths

Use `Router.paths` for type-safe URL building (typed from `src/routes.d.ts`):

```tsx
import { useNavigate } from '@solidjs/router'

const navigate = useNavigate()
navigate(Router.paths.blog('1')) // -> /blog/1
Router.paths.blog('1')() // '/blog/1'
Router.paths.blog('1')({ tab: 'comments' }, 'top') // '/blog/1?tab=comments#top'
```

Declarative head tags via `route.metadata`:

```ts
export const route = defineRoute({
  metadata: {
    title: 'About',
    description: 'About this site',
    canonical: '/about',
    meta: [{ property: 'og:type', content: 'website' }],
    links: [{ rel: 'alternate', href: '/feed.xml' }],
  },
})
```

Read collected route data inside route modules without importing `Router`
(avoiding circular imports):

```tsx
import { useRouteInfo, useRouteMetadata } from 'solid-file-router'

const info = useRouteInfo() // keyed by group-stripped path, e.g. info['/blog/:id']
const meta = useRouteMetadata()
```

Outside components, use `getRouteInfo()` / `getRouteMetadata()`. Type
`route.info` globally via module augmentation:

```ts
declare module 'solid-file-router' {
  interface RouteInfo {
    title: string
    order?: number
  }
}
```

## Detailed References

Read the relevant reference file when working on these topics:

- **Plugin options, runtime API, custom routers, export picking, and HTTP API routes**:
  [references/reference.md](references/reference.md)
- **Markdown / MDX routes with Satteri, frontmatter, component overrides, headings, and JSX mode**:
  [references/mdx.md](references/mdx.md)
- **Build-time SSG prerendering, `announceRoutes()`, custom server entry, and preview**:
  [references/ssg.md](references/ssg.md)
- **Upgrading from v0.7 or `1.0.0-beta.7` to v1.0.0**:
  [references/migration.md](references/migration.md)
