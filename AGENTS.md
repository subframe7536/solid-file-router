# AGENTS.md — solid-file-router

Maintainer guide for `solid-file-router` (v1 on the stable Solid 2 stack:
`solid-js@^2`, `@solidjs/web@^2`, `@solidjs/router@^2`, `vite@^8`).
For consumer-facing usage, see
[skills/solid-file-router/SKILL.md](skills/solid-file-router/SKILL.md).

## Commands & Verification

```bash
pnpm build            # Build library with tsdown
pnpm test             # Run vitest once (CI mode); single file: pnpm test -- tests/foo.test.ts
pnpm test:dev         # Vitest watch mode
pnpm qa               # Auto-fix lint (oxlint), format (oxfmt), and typecheck (tsrs)
pnpm lint             # oxlint
pnpm format           # oxfmt
pnpm typecheck        # tsrs --noEmit --fast
pnpm play             # Playground dev server
pnpm play:build       # Build library + playground
pnpm play:ssg:build   # Build library + SSG playground
```

Required full verification for production changes:

```bash
pnpm typecheck && pnpm test && pnpm lint
pnpm play:build && pnpm play:ssg:build
```

## Source & Test Map

| Concern                                                                       | Primary source                                                                           | Primary tests                                                                            |
| ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Vite preset, options, router wiring                                           | `src/plugin.ts`                                                                          | `tests/convention.test.ts`, `pnpm play:build`                                            |
| Filename convention + `DefaultFileSystemRouter`                               | `src/convention.ts`                                                                      | `tests/convention.test.ts`                                                               |
| `createFileRouter`, `definePage`/`defineRoute`, inheritance, `useHead`, draft | `src/index.ts`, `src/route.ts`                                                           | `tests/adapter.test.ts`                                                                  |
| Runtime route data, `Router.paths`                                            | `src/index.ts`                                                                           | `tests/router-context.test.ts`, `tests/router-paths.test.ts`                             |
| Scanning, manifest, duplicate routes, route tree                              | `src/fs/router.ts`, `src/fs/tree.ts`                                                     | `tests/fs.test.ts`, `tests/router-collision.test.ts`                                     |
| `virtual:routes` codegen, type writer, HMR watcher                            | `src/fs/plugin.ts`, `src/fs/types-gen.ts`, `src/fs/watcher.ts`                           | `tests/plugin.test.ts`                                                                   |
| Export picking (`?pick=`) & dead-code removal                                 | `src/fs/tree-shake.ts`                                                                   | `tests/tree-shake.test.ts`                                                               |
| API route matching/dispatch (`./api`)                                         | `src/fs/api.ts`                                                                          | `tests/fs.test.ts`                                                                       |
| MDX compile, Vite plugin, frontmatter, Solid 2 runtime                        | `src/mdx/plugin.ts`, `src/mdx/router.ts`, `src/mdx/frontmatter.ts`, `src/mdx/runtime.ts` | `tests/mdx-module.test.ts`, `tests/mdx-frontmatter.test.ts`, `tests/mdx-runtime.test.ts` |
| SSG prerender (`prerender-crawler`) + preview fallback                        | `src/ssg.ts`                                                                             | `tests/ssg.test.ts`, `pnpm play:ssg:build`                                               |
| Shared constants (`VID_*`), `Promisable`, Vite logger                         | `src/const.ts`                                                                           | —                                                                                        |
| Ambient declarations (`virtual:routes`, `*.md`, `*.mdx`)                      | `client.d.ts`                                                                            | `tests/` (indirect)                                                                      |

## Code & Testing Conventions

- **Formatting & lint**: `oxfmt` (no semicolons, single quotes, sorted imports)
  and `oxlint` (strict TS, `consistent-type-imports`, Solid rules: `<For>`,
  `<Show>`, self-closing components, no React deps).
- **Naming**: `VID_` for virtual module IDs, `REG_` for regexes; arrow functions
  for exports, `function` declarations for internal helpers; use
  `// @ts-expect-error` with description (never `@ts-ignore`).
- **Errors**: prefix thrown messages with `[solid-file-router]`; use Vite's
  `logger` for plugin warnings/info. `analyzeRouteModule` throws `SyntaxError`
  naming the file; MDX frontmatter serialization errors name the key path.
- **Tests**: Vitest in `tests/*.test.ts`. Use string arrays for pure path/tree
  tests; integration tests using temp dirs must clean them up reliably.

## Operating Rules & Invariants

- **Source of truth**: types and tests outrank prose. Never edit generated
  `playground/src/routes.d.ts` by hand or treat `dist/` as source.
- **Public contract**: preserve subpaths `solid-file-router`, `./plugin`,
  `./mdx`, `./api`, `./client`, and fixed manifest id `virtual:routes`. Keep
  `@solidjs/vite-plugin` out of this package's preset.
- **Vite root resolution**: `pagesDir` is resolved against the Vite **root** in
  the `config` hook (`BaseFileSystemRouter` eagerly resolves `dir` against cwd,
  and `fileRoutes` calls `router.getRoutes()` in `configEnvironment` before
  `configResolved`).
- **Routing & picking**: `/(app)` is the root group (stripped in route-tree
  paths); `_`-prefixed segments are ignored; `ignore` has no defaults; duplicate
  manifest paths pick the lexicographically smallest source with a warning and
  promote the next on deletion. `?pick=` covers `js/jsx/ts/tsx/mjs/cjs/mts/cts`
  and runs `route` and component picks as separate module instances.
- **Adaptation**: `Errored` receives an `ErrorAccessor` (`err()`);
  `loadingComponent`/`errorComponent`/`metadata` inherit down the tree unless
  blocked by `inherit`; `metadata` wires to `useHead`; `draft: true` drops the
  route and subtree in production; missing `errorComponent` logs errors in dev.
- **Types**: generated `routes.d.ts` only augments `FileRoutesRegister` in
  `client.d.ts` (never redeclares `routes`/`pageRoutes`). `Router.paths` is
  typed as `FileRoutePaths` (`any` until generated).
- **SSG**: prerenders on `ssr` `closeBundle` (client if no ssr env) via
  `prerender-crawler` with `autoSubfolderIndex: false` (`/` → `index.html`,
  `/x` and `/x/` → `x.html`, always `404.html`). `announceRoutes()` writes
  `x-prerender` for crawler requests only. Preview middleware registers
  pre-internal, strips `base`, decodes URLs, never reads outside `outDir`, and
  returns `404.html` (404) on misses.
- **MDX**: default `jsx: false` uses `jsxImportSource: 'solid-file-router/mdx'`
  (`dynamic()`-backed); `jsx: true | { overrides }` emits native JSX and
  flattens non-overridden tags. Overrides use static `mdx-components` discovery
  (no runtime context). Compiled modules export `headings` (`[]` by default) and
  auto-inject `frontmatter`, `headings`, `routePath`, `path`, `wrapperProps`,
  and `wrapperExprProps` through `MDXContent` (to Satteri's internal
  `MDXLayout`/`wrapper`) unless `wrapper: false` or `mdxContent` is set.
  `compileMdxRouteDocument` inherits `extendRoute` into `extendLoad`; `$$route`
  (`virtual:sfr-mdx-route:<src>`) keeps the `extendRoute` fast path and is
  inlined into `virtual:routes`. Frontmatter extraction matches Satteri fence
  rules (BOM, trailing whitespace); foreign queries (`?raw`) are skipped.

## Documentation Surfaces

Keep surfaces distinct and verify claims against source types/tests before edits:

- `README.md` — positioning, install, shortest setup, links
- `AGENTS.md` — maintainer rules, source/test map, invariants
- `skills/solid-file-router/SKILL.md` — user-facing setup, conventions, runtime
- `skills/solid-file-router/references/` — `reference.md`, `ssg.md`, `mdx.md`, `migration.md`
