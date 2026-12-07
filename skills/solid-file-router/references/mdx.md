# MDX Routes

Built-in Markdown/MDX routes compiled with Satteri on the Solid 2 stack.

## Setup

Install the optional peer dependencies (`yaml` is required when using YAML
frontmatter):

```bash
pnpm add -D satteri yaml
```

Enable `mdx` in `vite.config.ts`:

```ts
import solid from '@solidjs/vite-plugin'
import { fileRouter } from 'solid-file-router/plugin'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [solid({ extensions: ['.jsx', '.tsx', '.md', '.mdx'] }), fileRouter({ mdx: true })],
})
```

- `.md` and `.mdx` files under `pagesDir` follow the same filename conventions
  (`post.mdx` → `/post`, `blog/[id].mdx` → `/blog/:id`).
- Registering `.md`/`.mdx` in `solid({ extensions })` is required whenever the
  compiled output contains JSX syntax (when `mdx: { jsx: true }` or when
  `extendLoad` returns `mdxContent`). Default runtime mode emits `jsx()` calls
  and does not require it.
- Imports with foreign Vite queries (`?raw`, `?url`, `?inline`, `?worker`) are
  left untouched — `import raw from './README.md?raw'` still returns the source
  string.

## Frontmatter & Module Shape

Compiled modules export `route`, `frontmatter`, `headings`, and a default
`MDXContent` component:

```ts
import Post, { frontmatter, headings, route } from './post.mdx'
```

Route config is read from **top-level frontmatter keys** (not a nested `route:`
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

Supported route keys in frontmatter: `info`, `matchFilters` (regex literals
`/x/` or string arrays), `inherit`, `draft`, `metadata`.

Frontmatter rules:

- YAML frontmatter (`---` ... `---` or `...`) is supported; TOML (`+++`) is
  rejected.
- Values must be JSON-like plain data, `Date`, or `RegExp`. Non-finite numbers
  (`.inf`, `.nan`) and YAML types like `!!binary`, `!!set`, or `!!omap` fail
  the build with the offending key path.
- With `solid-file-router/client` types, `route` is `MdxRouteConfig`,
  `frontmatter` is `Record<string, unknown>`, `headings` is
  `ReadonlyArray<MdxHeading>` (`[]` when `mdx.headings` is disabled), and the
  default export accepts `MDXContentProps` (`components?: MDXComponents`).

## Component Overrides

MDX uses a **static file convention** instead of runtime `MDXProvider` /
`MDXContext`. Create `src/mdx-components.tsx` (or `mdx-components.tsx` under the
Vite root) exporting `useMDXComponents`:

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

- Auto-discovered paths: `src/mdx-components.{tsx,ts,jsx,js}` or
  `mdx-components.{tsx,ts,jsx,js}`.
- Custom path or package specifier: `fileRouter({ mdx: { components: 'src/custom-mdx.tsx' } })`.
- When absent, MDX uses `props.components` only.
- **Layout `wrapper` convention**: register `wrapper` in `useMDXComponents()`
  typed with `MdxWrapperProps<TFrontmatter>` (exported from
  `solid-file-router/mdx` and `solid-file-router/plugin`). Unless
  `mdx.wrapper: false` or `extendLoad` returns `mdxContent`, compiled modules
  automatically pass `frontmatter`, `headings`, `routePath`, `path`, and any
  `wrapperProps` / `wrapperExprProps` through `MDXContent` to `wrapper` (in both
  `jsx: false` and `jsx: true` modes, without double-wrapping). Caller runtime
  props override injected props.

## `MdxOptions`

`mdx` accepts `true` or an options object (extending Satteri's
`MdxCompileOptions` except `jsx`):

| Option        | Type                                                                                       | Notes                                                                                                   |
| ------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| `components`  | `string`                                                                                   | Custom `useMDXComponents()` module path/specifier                                                       |
| `jsx`         | `boolean \| { overrides?: string[] }`                                                      | Emit native JSX for `@solidjs/vite-plugin`; `overrides` keeps listed tags overridable                   |
| `headings`    | `boolean \| { minDepth?, maxDepth?, slugify?, injectIds? }`                                | Extracts `document.headings` (`{ depth, text, slug }[]`), exports `headings`, and injects heading `id`s |
| `wrapper`     | `boolean` (default `true`)                                                                 | Auto-inject `frontmatter`/`headings`/`routePath`/`path` and `wrapperProps` into `MDXContent`            |
| `extendRoute` | `(doc: MdxRouteInput, ctx: MdxLoadContext<TData>) => Partial<MdxRouteConfig> \| undefined` | Fast-path route config hook (no full MDX compile); its result is inherited by `extendLoad`              |
| `extendLoad`  | `(doc: MdxRouteDocument, ctx: MdxLoadContext<TData>) => MdxLoadExtension \| undefined`     | Full-compile hook returning `{ imports?, routeConfig?, wrapperProps?, wrapperExprProps?, mdxContent? }` |

### `extendRoute` vs `extendLoad`

Prefer `extendRoute` when deriving route metadata/info from frontmatter or
headings — it avoids compiling the full MDX body to build the route manifest.
During full module compilation, `extendRoute` runs first and its merged
`routeConfig` is passed to `extendLoad` as `document.routeConfig` (which
`extendLoad` can extend or override without recomputing it).

Use `extendLoad` with `wrapperProps` / `wrapperExprProps` to pass extra static
or imported data to your `mdx-components` `wrapper` without needing JSX syntax:

```ts
fileRouter({
  mdx: {
    headings: true,
    extendRoute: ({ frontmatter }) => ({
      metadata: {
        title: typeof frontmatter.title === 'string' ? frontmatter.title : undefined,
      },
    }),
    extendLoad: (_doc, { sourcePath }) => ({
      imports: ["import apiDoc from 'virtual:api-doc/button'"],
      wrapperProps: { sourcePath }, // serialized like frontmatter/route
      wrapperExprProps: { apiDoc: 'apiDoc' }, // raw JS expression from imports
    }),
  },
})
```

For full control over the rendered JSX tree, return `mdxContent` (takes
precedence over `wrapperProps` / automatic wrapping and requires `.md`/`.mdx` in
`solid({ extensions })`).

### Headings

`headings: true` populates `document.headings` for both `extendRoute` and
`extendLoad` and injects `id` attributes into rendered headings. Duplicate slugs
get `-2`, `-3`, ... suffixes. Explicit attribute ids
(`features: { attributes: true }`, `## Usage {#usage-api}`) are honored.

### `jsx` Mode & Reactivity

- **Default (`jsx: false`)**: compiles with
  `jsxImportSource: 'solid-file-router/mdx'`. Solid's JSX transform does not run
  on `.mdx`, so pass signal accessors directly (`{count}`) for reactive
  children.
- **Native JSX (`jsx: true` or `{ overrides: ['a', 'h1'] }`)**: compiles through
  `@solidjs/vite-plugin` so standard `{count()}` expressions are reactive and
  static intrinsic tags are optimized. Non-overridden tags are flattened to
  native JSX; list tags you still want to override via `mdx-components` or
  `props.components` in `jsx.overrides`. Requires `.md`/`.mdx` in
  `solid({ extensions })`.
