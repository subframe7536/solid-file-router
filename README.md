# solid-file-router

Type-safe file-based routing for Solid and Vite.

`solid-file-router` is a thin preset over the official Solid 2 stack —
built-in filesystem routing scans route modules, `@solidjs/router` handles matching,
and `createFileRouter()` adapts the generated route tree with inherited
loading/error boundaries, `useHead` metadata, and draft routes. It also
supports nested layouts and build-time SSG (Static Site
Generation).

> [!NOTE]
> v1 targets the stable Solid 2 stack and is ESM only. It requires
> `solid-js@^2`, `@solidjs/web@^2`, `@solidjs/router@^2`, `vite@^8`, and
> `@solidjs/vite-plugin@^3`.
>
> Upgrading from v0.7? Read the [Migration Guide](skills/solid-file-router/references/migration.md) first —
> `createRoute`, `FileRouter`, `generatePath`, and several plugin options were
> replaced or removed.

## Features

- File routes from `src/pages/**/*.{js,jsx,ts,tsx}` (plus `md`/`mdx` with `mdx: true`), or
  several route trees via `pagesDir`
- Generated manifest types (`src/routes.d.ts`) and typed `Router.paths` builders
- `_app.tsx`, pathless `_layout.tsx`, and `404.tsx` conventions
- Route `preload`, `matchFilters`, metadata, and lazy components (with `eager` opt-out
  to avoid an initial dynamic-import waterfall)
- Inherited loading and error components (`Loading`/`Errored`)
- `defineRoute`/`definePage` helpers for fully typed route modules
- Single filename convention; custom scanning via the `router` escape hatch
- Built-in Markdown/MDX routes compiled with Satteri
- Build-time static HTML generation through the start handler

## Install

Install the router and the Solid/Vite dependencies:

```bash
pnpm add solid-file-router @solidjs/router @solidjs/web solid-js
pnpm add -d vite @solidjs/vite-plugin
# Optional: required for Markdown/MDX routes and YAML frontmatter
pnpm add -D satteri yaml
```

Route scanning, code splitting, and type generation integrate seamlessly with
the `@solidjs/vite-plugin` stack — no extra transforms to install. This package
does not configure `@solidjs/vite-plugin`; keep that plugin in your application's
Vite config.

## Quick Start

Configure Vite:

```ts
// vite.config.ts
import solid from '@solidjs/vite-plugin'
import { fileRouter } from 'solid-file-router/plugin'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [solid(), fileRouter()],
})
```

Load the generated virtual-module types:

```jsonc
// tsconfig.json
{
  "compilerOptions": {
    "jsx": "preserve",
    "jsxImportSource": "@solidjs/web",
    "types": ["solid-file-router/client"],
  },
}
```

Create a page:

```tsx
// src/pages/index.tsx
import { definePage, defineRoute } from 'solid-file-router'

export const route = defineRoute({
  info: { title: 'Home' },
})

export default definePage(() => <h1>Hello</h1>)
```

Render the generated router:

```tsx
// src/index.tsx
import { render } from '@solidjs/web'
import { createFileRouter } from 'solid-file-router'

const Router = createFileRouter()

render(() => <Router>{(props) => <>{props.children}</>}</Router>, document.getElementById('root')!)
```

An `_app.tsx` root layout is recommended but optional. Without one, routes
render at the top level of the router.

## Documentation

| Document                                                            | Use it for                                                            |
| ------------------------------------------------------------------- | --------------------------------------------------------------------- |
| [Guide (Skill)](skills/solid-file-router/SKILL.md)                  | Setup, file conventions, layouts, navigation, and metadata            |
| [SSG Guide](skills/solid-file-router/references/ssg.md)             | Prerender setup, route selection, output, preview, and server entries |
| [MDX Guide](skills/solid-file-router/references/mdx.md)             | Satteri setup, Markdown routes, component overrides, and HMR          |
| [Reference](skills/solid-file-router/references/reference.md)       | Exact plugin options, generated modules, types, and runtime APIs      |
| [Migration Guide](skills/solid-file-router/references/migration.md) | Upgrade breaking changes and migration from v0.7                      |
| [AGENTS.md](AGENTS.md)                                              | Repository map, invariants, code style, and verification workflows    |

Opt in to SSG with `fileRouter({ ssg: true })` and to Markdown/MDX with
`fileRouter({ mdx: true })`. SSG requires `solid({ start: true, ssr: true })`
and a `src/App.tsx`; MDX requires the optional `satteri` peer dependency and
`.mdx` (plus `.md` when using `jsx: true` or `extendLoad.mdxContent`) in the
`@solidjs/vite-plugin` `extensions`. Pass an MDX options object to
wrap generated content with `extendLoad`, or add `src/mdx-components.tsx`
for static component overrides. Follow the dedicated guides for complete,
copyable setup.

To combine route trees, pass an array to `pagesDir`, with optional per-entry
`extensions` and `ignore`:

```ts
fileRouter({
  pagesDir: ['src/pages', { dir: 'content', extensions: ['md', 'mdx'] }],
  mdx: true,
  ignore: ['**/*.test.tsx'],
  eager: ['/(app)', '/'],
})
```

Markdown/MDX frontmatter is optional, but using it requires the optional
`yaml` peer dependency. See the [MDX guide](skills/solid-file-router/references/mdx.md) for details.

## Development

This repository uses pnpm:

```bash
pnpm build
pnpm test
pnpm lint
pnpm typecheck
```

Run the playground with `pnpm play`. Repository-specific instructions are in
[AGENTS.md](AGENTS.md).

## License

MIT

## Credit

Inspired by [`generouted`](https://github.com/oedotme/generouted).
