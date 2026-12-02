# MDX Guide

Built-in Markdown/MDX routes compiled with Satteri on the Solid 2 stack.

## Setup

Install the optional peers and enable the plugin:

```bash
pnpm add -D satteri yaml
```

```ts
// vite.config.ts
import solid from '@solidjs/vite-plugin'
import { fileRouter } from 'solid-file-router/plugin'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [solid({ extensions: ['.jsx', '.tsx', '.md', '.mdx'] }), fileRouter({ mdx: true })],
})
```

`.md` and `.mdx` files inside `pagesDir` become routes through the same
`DefaultFileSystemRouter` filename rules (`post.mdx` → `/post`, `blog/[id].mdx` →
`/blog/:id`).

Registering `.md`/`.mdx` with `solid({ extensions })` is required whenever the
compiled module contains JSX syntax: with `jsx: true`, or when `extendLoad`
returns `mdxContent` (it is emitted as raw JSX into both `.md` and `.mdx`
modules). The default runtime mode emits plain `jsx()` calls and does not need it.

Only plain Markdown module ids are compiled. Imports handled by other loaders —
`?raw`, `?url`, `?inline`, `?worker`, ... — are left untouched, so
`import readme from './README.md?raw'` still yields the source string.

## Module shape

Compiled modules export `route`, `frontmatter`, and a default component:

```ts
export const route = { draft: true }
export const frontmatter = { title: 'Test Post' }
export default MDXContent
```

Route config comes from **top-level frontmatter keys** (not a nested `route:`
block):

```yaml
---
title: Guide
draft: true
metadata:
  title: Guide | Docs
matchFilters:
  lang: /en|zh/
---
```

Supported frontmatter route keys: `info`, `matchFilters` (regex literals
`/x/` or string arrays), `inherit`, `draft`, `metadata`.

Frontmatter detection follows Satteri exactly, so route data and the compiled
component always agree: a leading BOM is allowed, the opening fence may end in
spaces or tabs, the closing fence may end in spaces, and YAML may close with
`...`. TOML (`+++`) frontmatter is rejected.

Frontmatter and route config are serialized into JavaScript modules, so values
must be plain objects, arrays, strings, finite numbers, booleans, `null`,
`Date` or `RegExp`. Non-finite numbers (`.inf`, `.nan`) and YAML types such as
`!!binary`, `!!set` or `!!omap` fail the build with the offending key path.
A `__proto__` key is kept as an ordinary own property.

`frontmatter` is also exported for direct imports:

```ts
import Post, { frontmatter, route } from './post.mdx'
```

With `solid-file-router/client` types, `route` is typed as `MdxRouteConfig`,
`frontmatter` as `Record<string, unknown>`, and the default export accepts
`components?: MDXComponents` (`MDXContentProps`, all exported from
`solid-file-router/mdx`).

## Code splitting

An MDX route's `$$route` ref points at `virtual:sfr-mdx-route:<src>`. With
`fileRouter({ mdx })`, its `route` data is resolved at build time and inlined
directly into `virtual:routes` as a serialized object, so no extra module is
loaded and the manifest never bundles the compiled MDX component — it stays in
its own lazy chunk. The virtual module itself (exporting `route` and
`frontmatter`) is only loaded when something imports it directly.

Route data is resolved on a fast path: frontmatter parsing plus `extendRoute`
(and Satteri's mdast pass when `headings` is enabled). Only when `extendLoad`
is set **without** `extendRoute` does it run the full Satteri compilation so
`extendLoad`'s `routeConfig` applies; that result is cached and shared with
the component transform. Prefer `extendRoute` for route metadata.

## Component overrides

MDX component overrides use a static file convention instead of runtime context:
create `src/mdx-components.tsx` (or `mdx-components.tsx` under the Vite root)
exporting `useMDXComponents`:

```tsx
// src/mdx-components.tsx
import type { MDXComponents } from 'solid-file-router/mdx'

export function useMDXComponents(components: MDXComponents = {}): MDXComponents {
  return {
    h1: (props) => <h1 class="heading" {...props} />,
    ...components,
  }
}
```

The plugin automatically discovers `src/mdx-components.{tsx,ts,jsx,js}` (or
`mdx-components.{tsx,ts,jsx,js}`) and wires it as Satteri's
`providerImportSource`. To use a custom path or package specifier, pass
`mdx: { components: 'src/custom-mdx-components.tsx' }` (or Satteri's
`providerImportSource`). When no custom module is present, MDX compiles without
a provider import and uses `props.components` only.

During development, creating or deleting the components module (an
auto-discovered candidate or the `mdx.components` path) recompiles and reloads
open MDX modules; edits to an existing module go through normal HMR.

## `extendLoad`

`extendLoad(document, context)` extends the generated module without taking
over compilation:

```ts
fileRouter({
  mdx: {
    extendLoad: ({ frontmatter }) => ({
      // frontmatter values are `unknown` — narrow them before use
      routeConfig: {
        metadata: {
          title: typeof frontmatter.title === 'string' ? frontmatter.title : undefined,
        },
      },
      // or JSX for the rendered body (props, components, MDXContent in scope)
      mdxContent: '<MDXContent components={components} />',
    }),
  },
})
```

`mdxContent` is a JSX expression evaluated by the generated route component;
`routeConfig` shallow-overrides the frontmatter-derived config. Because
`mdxContent` is emitted as JSX, register `.md` and `.mdx` with
`solid({ extensions })` when using it (see [Setup](#setup)).

## Headings

`headings: true` (or `{ minDepth, maxDepth, slugify, injectIds }`) extracts
`document.headings` for both `extendRoute` and `extendLoad` and injects matching
`id` attributes during full compilation. Duplicate slugs get `-2`, `-3`, ...
suffixes. Explicit ids from Satteri's attribute syntax
(`features: { attributes: true }`, `## Usage {#usage-api}`) are honored by both
paths and still count toward duplicate suffixes. Ids added by custom
`mdastPlugins`/`hastPlugins` are only visible to the full compile
(`extendLoad`), not to the route-only `extendRoute` pass.

## `jsx` mode & SSR note

By default Satteri compiles with `jsx: false` and
`jsxImportSource: 'solid-file-router/mdx'`, routing intrinsic expressions like
`<_components.h1>` through cached `dynamic()` components so they work on both
client and SSR. Because Solid's JSX compiler does not transform `.mdx` in this
mode, pass signal accessors directly (e.g. `{count}`) for reactive children.

To compile MDX through Solid's JSX compiler (so standard `{count()}` expressions
are reactive and static tags are optimized), enable `jsx`:

```ts
fileRouter({
  mdx: {
    jsx: true, // or { overrides: ['a', 'h1'] } to keep selected tags overridable
  },
})
```

With `jsx: true`, static intrinsic tags (`<_components.p>`, `<_components.h1>`)
are flattened to native JSX elements. List any tags you still want to override
via `mdx-components` or `props.components` in `jsx.overrides` (requires `.md`/`.mdx`
in `@solidjs/vite-plugin`'s `extensions`).
