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
  plugins: [solid({ extensions: ['.jsx', '.tsx', '.mdx'] }), fileRouter({ mdx: true })],
})
```

`.md` and `.mdx` files inside `pagesDir` become routes through the same
`defaultConvention` filename rules (`post.mdx` → `/post`, `blog/[id].mdx` →
`/blog/:id`).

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

`frontmatter` is also exported for direct imports:

```ts
import Post, { frontmatter, route } from './post.mdx'
```

## Code splitting

`$$route` points at a virtual module (`virtual:sfr-mdx-route:<src>`) that
re-compiles only `route`/`frontmatter`. The manifest never eagerly bundles the
compiled MDX component — it stays in its own lazy chunk.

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

## `extendLoad`

`extendLoad(document, context)` extends the generated module without taking
over compilation:

```ts
fileRouter({
  mdx: {
    extendLoad: ({ frontmatter }) => ({
      routeConfig: { metadata: { title: frontmatter.title } },
      // or JSX for the rendered body (props, components, MDXContent in scope)
      mdxContent: '<MDXContent components={components} />',
    }),
  },
})
```

`mdxContent` is a JSX expression evaluated by the generated route component;
`routeConfig` shallow-overrides the frontmatter-derived config.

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
