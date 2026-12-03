# AGENTS.md - solid-file-router

## Project Overview

Type-safe file-based router for Solid 2 over the official stack
(`@solidjs/router`, `@solidjs/web`, `@solidjs/vite-plugin`).
The package provides:

- Built-in filesystem routing implementation using Vite's `parseSync`, `tinyglobby`, `picomatch`, and `radix3`
- `fileRouter()` Vite preset (`fileRoutes`)
- `DefaultFileSystemRouter` — the single built-in filename convention;
  custom scanning via the `router` option
- `createFileRouter()` runtime adapter: inherited loading/error components,
  `useHead` metadata, draft routes, augmentable `RouteInfo`
- MDX routes via Satteri (`export const route` + default component)
- SSG prerendering through the start `handleRequest`
- Consumers configure `@solidjs/vite-plugin` separately in app Vite configs

## Build / Lint / Test Commands

```bash
pnpm build          # Build library with tsdown
pnpm test           # Run vitest once (CI mode)
pnpm test:dev       # Run vitest watch mode
pnpm lint           # Lint with oxlint
pnpm format         # Format with oxfmt
pnpm typecheck      # TypeScript type checking (tsrs --noEmit --fast)
pnpm qa             # Auto-fix lint, format, then typecheck
pnpm oxc            # Lint + auto-fix + format in one pass
pnpm release        # Build -> lint -> test -> bump version
```

### Running a Single Test

```bash
# Run a specific test file (pnpm test already runs vitest --run)
pnpm test -- tests/convention.test.ts

# Run tests matching a pattern
pnpm test -t "duplicate route paths"

# Watch a single test file
pnpm test:dev tests/tree-shake.test.ts
```

### Playground

```bash
pnpm play           # Dev server for playground/
pnpm play:build     # Build playground
pnpm play:preview   # Preview playground build
```

## Code Style

### Imports

- Use `import type { ... }` for type-only imports (enforced by `typescript/consistent-type-imports`)
- No semicolons (oxfmt config: `"semi": false`)
- Single quotes (oxfmt config: `"singleQuote": true`)
- Import order (auto-sorted by oxfmt):
  1. Side effects
  2. Built-in Node modules
  3. External packages
  4. Internal modules
  5. Parent/relative imports
  6. Sibling/index imports

### Formatting

- Formatter: `oxfmt` (config in `oxfmt.config.ts`); linter: `oxlint` (`oxlint.config.ts`)
- Tab or space: inferred from existing code (2-space indent)
- Ignore file: `playground/src/routes.d.ts` (generated)

### TypeScript

- `strict: true`, `strictNullChecks: true`, `noEmit: true`
- Target: `ESNext`, Module: `ESNext`, resolution: `bundler`
- Use `// @ts-expect-error` with description (enforced), never `// @ts-ignore`
- Prefer `as const` over explicit type annotations where possible

### Naming Conventions

- Virtual module ID constants: `VID_` prefix, uppercase with underscores (`VID_EXTRACT`, `VID_MDX_ROUTE` in `src/const.ts`)
- Private implementation: descriptive names, no underscore prefix convention
- Regex constants: `REG_` prefix (e.g., `REG_GROUP`, `REG_PARAM`)
- Test files: `*.test.ts` in `tests/` directory

### Functions & Variables

- Prefer `const` arrow functions for exports, `function` declarations for internal helpers
- `curly: "error"` - always use braces for control flow
- `eqeqeq: ["error", "smart"]` - strict equality except `== null`
- `no-var: "error"` - use `let`/`const` only

### Error Handling

- Tests use `expect(...).rejects.toThrow(...)` pattern
- Plugin errors use Vite's logger: `logger.info(...)` / `logger.warn(...)`
- Route module analysis (`analyzeRouteModule`) throws a `SyntaxError` naming the file for
  unparsable route modules; MDX frontmatter serialization errors name the key path
- Prefix thrown error messages with `[solid-file-router]`

### Solid.js Specific (src/** and playground/**)

- `solid/prefer-for` - use `<For>` instead of `.map()`
- `solid/prefer-show` - use `<Show>` instead of ternary for conditionals
- `solid/no-react-deps` - no React-specific hooks or patterns
- `solid/self-closing-comp` - self-close components with no children
- `solid/no-innerhtml` - disallow `innerHTML` except static content

## Architecture

```
src/
  index.ts          # Public runtime entry (createFileRouter + typed paths, route-data
                    #   readers, announceRoutes, defineRoute/definePage re-exports)
  plugin.ts         # Vite preset orchestration (fileRouter -> fileRoutes)
  const.ts          # Shared constants, Promisable, and logger
  convention.ts     # DefaultFileSystemRouter — filename table + ignore globs
  route.ts          # adaptFileRoutes + route config types + RouteMetadata/RouteInfo
  fs/               # In-house filesystem routing (tinyglobby, picomatch, radix3, Vite parseSync AST)
    router.ts       #   BaseFileSystemRouter / CompositeFileSystemRouter: scan, duplicates, events
    convention.ts   #   PageFileSystemRouter + route module analysis
    plugin.ts       #   fileRoutes(): virtual:routes codegen, build inputs, type writer
    types-gen.ts    #   generated routes.d.ts (augments FileRoutesRegister)
    tree-shake.ts   #   ?pick= export picking and dead-code removal
    tree.ts         #   buildRouteTree / stripRouteGroups
    watcher.ts      #   dev-server file events -> manifest HMR
    api.ts          #   ./api subpath: radix3 API route matcher + handler
  mdx/              # MDX runtime, Satteri compilation, and Vite plugin
  ssg.ts            # Prerender plugin over prerender-crawler + preview fallback
```

## Testing Conventions

- Framework: vitest (imports from `vitest`)
- Test files in `tests/` directory, source in `src/`
- Use `describe`/`it`/`expect` pattern
- Use `toMatchInlineSnapshot()` for complex output verification
- Use `beforeEach` for test isolation (e.g., cache invalidation)
- Use string arrays for pure path/tree unit tests; integration tests that exercise
  Vite, code generation, or file watching may use unique temporary directories and
  must clean them up reliably.

## Key Patterns

### Virtual Modules

- `virtual:routes` - route manifest module (fixed id);
  exports default flat manifest + `pageRoutes` tree. Its types live in
  `client.d.ts`; the generated `routes.d.ts` only augments `FileRoutesRegister`.
- `virtual:sfr-mdx-route:<src>` - MDX route config module (normally inlined into
  `virtual:routes`)

### Route adaptation

`adaptFileRoutes` walks the `pageRoutes` tree and wraps each component in
`Errored`/`Loading` boundaries, wires `metadata` to `useHead`, drops `draft`
routes in production, and collects `routeInfo`/`routeMetadata`.

### Component Inheritance

Loading and error components cascade `_app.tsx` -> `_layout.tsx` -> route file;
`metadata` cascades and merges the same way. Controlled per-route via `inherit`
(`false` or `{ loading?, error?, metadata? }`).

## Operating Rules

For consumer-facing integration and usage instructions, see
[skills/solid-file-router/SKILL.md](skills/solid-file-router/SKILL.md).

1. Treat source types and tests as the current truth. Documentation can lag.
2. Do not edit generated route declarations (`playground/src/routes.d.ts`) by
   hand; regenerate them through the plugin's type writer.
3. Keep `@solidjs/vite-plugin` out of this package's plugin preset — consumers
   configure it in their own Vite config.
4. Preserve the public subpath contract: runtime in `solid-file-router`, plugin
   in `solid-file-router/plugin`, MDX runtime in `solid-file-router/mdx`, API
   handler in `solid-file-router/api`, ambient types in
   `solid-file-router/client`, and fixed manifest id `virtual:routes`.
5. `pagesDir` is resolved against the Vite **root** in the `config` hook —
   `BaseFileSystemRouter` otherwise eagerly resolves `dir` against cwd, and
   the route plugin calls `router.getRoutes()` from `configEnvironment` before
   `configResolved` runs.
6. This is v1 on the stable Solid 2 stack (`solid-js@^2`, `@solidjs/router@^2`).

## Repository Source Map

| Concern                                                                       | Primary source                                                 | Primary tests                                                |
| ----------------------------------------------------------------------------- | -------------------------------------------------------------- | ------------------------------------------------------------ |
| Vite preset, options, router wiring                                           | `src/plugin.ts`                                                | `tests/convention.test.ts`                                   |
| Filename convention + `DefaultFileSystemRouter`                               | `src/convention.ts`                                            | `tests/convention.test.ts`                                   |
| `createFileRouter`, `definePage`/`defineRoute`, inheritance, `useHead`, draft | `src/index.ts`, `src/route.ts`                                 | `tests/adapter.test.ts`                                      |
| SSG prerender + preview fallback                                              | `src/ssg.ts`                                                   | `tests/ssg.test.ts`                                          |
| MDX compile & Vite plugin (route/frontmatter, static `mdx-components`)        | `src/mdx/router.ts`, `src/mdx/plugin.ts`                       | `tests/mdx-module.test.ts`                                   |
| MDX frontmatter parsing                                                       | `src/mdx/frontmatter.ts`                                       | `tests/mdx-frontmatter.test.ts`                              |
| Scanning, manifest, duplicate routes, route tree                              | `src/fs/router.ts`, `src/fs/tree.ts`                           | `tests/fs.test.ts`, `tests/router-collision.test.ts`         |
| `virtual:routes` codegen, type generation, HMR watcher                        | `src/fs/plugin.ts`, `src/fs/types-gen.ts`, `src/fs/watcher.ts` | `tests/plugin.test.ts`                                       |
| Export picking (`?pick=`)                                                     | `src/fs/tree-shake.ts`                                         | `tests/tree-shake.test.ts`                                   |
| API route matching/dispatch (`./api`)                                         | `src/fs/api.ts`                                                | `tests/fs.test.ts`                                           |
| Runtime route data, `Router.paths`                                            | `src/index.ts`                                                 | `tests/router-context.test.ts`, `tests/router-paths.test.ts` |
| MDX Solid 2 runtime + jsx-runtime                                             | `src/mdx/runtime.ts`                                           | `tests/mdx-runtime.test.ts`                                  |
| `virtual:routes` + `*.mdx` declarations                                       | `client.d.ts`                                                  | `tests/` (indirect)                                          |

## Behavioral Invariants

### Route generation

- Built-in filesystem routing scans `pagesDir` for `extensions`
  (`js/jsx/ts/tsx` plus `md/mdx` when `mdx` is enabled).
- `/(app)` is the root group; group segments appear in manifest paths and are
  stripped in route-tree paths.
- `_`-prefixed segments never generate pages; `ignore` globs match paths
  relative to `pagesDir` and have no built-in defaults.
- `404.tsx` maps to `*404`; `[id]` → `:id`; `-[x]` → `:x?` optional param;
  `[...x]`/`-[...x]` → `*x` splats.
- Two files mapping to the same manifest path: the lexicographically smallest
  source wins with a console warning; removing it promotes the next one.
- `?pick=` narrows module exports — never bypass it for config reads. Picking
  supports `js/jsx/ts/tsx/mjs/cjs/mts/cts`; the `route` pick and the component
  pick are separate module instances.

### Boundary and config adaptation

- `Errored` fallback receives an `ErrorAccessor` — call `err()` for the error.
- `loadingComponent`/`errorComponent` inherit down the tree; `inherit` blocks.
- `metadata` becomes `useHead` tags registered inside the route component.
- `draft: true` survives dev builds and is filtered in production (with its
  subtree).
- Without an `errorComponent`, errors are logged in development.

### Types

- `virtual:routes` exports the flat manifest (default) and `pageRoutes` tree.
- Generated `src/routes.d.ts` augments `FileRoutesRegister` (declared in
  `client.d.ts`); never redeclare the module's `routes`/`pageRoutes` consts.
- `Router.paths` is typed as `FileRoutePaths` from the registered manifest
  (`any` until the file is generated).
- `Router.paths.<seg>(params)` returns a `TypedPath` node — call it for the
  string, pass search/hash on the terminal call.
- `Router.fileRoutes`/`routeInfo`/`routeMetadata` come from `createFileRouter`.

### SSG

- Requires `solid({ start: true, ssr: true })` (or `ssg.serverEntry` for a
  custom `Request → Response` handler).
- Prerender runs on the **ssr** environment's `closeBundle` (client when no
  ssr env exists) through the `prerender-crawler` engine; `SsgOptions`
  passes all engine options through (`crawlLinks`, `retries`, `integrations`, …).
- `announceRoutes()` (server render, ambient `getRequestEvent`) announces the
  manifest's static routes on the `x-prerender` hint header — crawler
  requests only. `extraPaths` announces app-expanded dynamic pages.
- `/` → `index.html`, `/x` and `/x/` → `x.html` (routes are normalized), always
  `404.html`.
- Preview middleware registers **pre-internal** — misses return `404.html`
  with status 404; dynamic routes are not served. It strips Vite's `base`,
  decodes URLs, and never reads outside `outDir`.

### MDX

- Default `jsx: false` compiles with `jsxImportSource: 'solid-file-router/mdx'`,
  routing intrinsic elements through cached `dynamic()` components so they work
  on both client and SSR. Enabling `mdx: { jsx: true | { overrides } }` emits
  native JSX for Solid's compiler and flattens non-overridden `_components.<tag>`
  tags (wrapping overridden tags with `resolveMdxComponents`).
- Component overrides use a static file convention
  (`src/mdx-components.{tsx,ts,jsx,js}` or `mdx-components.{tsx,ts,jsx,js}`, or
  `mdx.components`) wired as Satteri's `providerImportSource` — there is no
  runtime `MDXContext` or `MDXProvider`. When absent, MDX compiles without a
  provider import and uses `props.components` only.
- `$$route` points at `virtual:sfr-mdx-route:<src>`; with `fileRouter({ mdx })`
  its route data is inlined into `virtual:routes`, so the compiled component
  never lands in the manifest chunk.
- Route-only frontmatter extraction must match Satteri's fence rules (BOM,
  trailing whitespace); `.md`/`.mdx` ids with foreign queries (`?raw`) are
  not compiled.

## Change-to-Test Matrix

| Change                           | Narrow verification                                                                             |
| -------------------------------- | ----------------------------------------------------------------------------------------------- |
| Filename conventions, ignores    | `pnpm test -- tests/convention.test.ts`                                                         |
| Inheritance, metadata, draft     | `pnpm test -- tests/adapter.test.ts`                                                            |
| SSG paths, filename map, filters | `pnpm test -- tests/ssg.test.ts`                                                                |
| MDX module/runtime/frontmatter   | `pnpm test -- tests/mdx-module.test.ts tests/mdx-runtime.test.ts tests/mdx-frontmatter.test.ts` |
| Export picking                   | `pnpm test -- tests/tree-shake.test.ts`                                                         |
| Manifest codegen, duplicates     | `pnpm test -- tests/plugin.test.ts tests/router-collision.test.ts`                              |
| Plugin/options/pipeline          | `pnpm play:build`                                                                               |
| SSG end-to-end                   | `pnpm play:ssg:build`                                                                           |

Required full verification for production changes:

```bash
pnpm typecheck && pnpm test && pnpm lint
pnpm play:build && pnpm play:ssg:build
```

## Documentation Maintenance

Before changing documentation, verify claims in this order:

1. Public types in `src/index.ts`, `src/plugin.ts`, `src/route.ts`,
   `src/convention.ts`, `client.d.ts`
2. Defaults and generated behavior in implementation
3. Expected edge cases in tests
4. Runnable configuration in `playground`
5. Existing prose

Keep the documentation surfaces distinct:

- `README.md`: positioning, installation, shortest working setup, navigation
- `AGENTS.md`: maintainer conventions, architecture, invariants, and verification workflows
- `skills/solid-file-router/SKILL.md`: user-facing entry point for setup, conventions, layouts, navigation, and metadata
- `skills/solid-file-router/references/reference.md`: complete public behavior and exact defaults
- `skills/solid-file-router/references/ssg.md`: the end-to-end static generation workflow
- `skills/solid-file-router/references/mdx.md`: built-in Markdown/MDX setup and component customization
- `skills/solid-file-router/references/migration.md`: upgrade breaking changes

Do not copy a full reference section back into the README. Link to the owning
document and keep one canonical explanation for each behavior.

## Generated and Derived Files

- Consumer `src/routes.d.ts` files are generated by the plugin's type writer.
- `playground/src/routes.d.ts` is generated; do not hand-edit.
- `dist/` is build output. Do not use it as the primary source for documentation
  or implementation decisions.
- `virtual:routes` exists only through Vite plugin resolution; its public type
  declaration is `client.d.ts`.

## Handoff Checklist

- The requested behavior is covered without unrelated refactors.
- Public imports and generated shapes remain compatible or the breaking change
  is explicitly documented.
- Relevant narrow tests pass.
- `pnpm typecheck`, `pnpm test`, `pnpm lint` pass when applicable.
- Generated files were changed only through their owning generator.
- Documentation links resolve and examples match current imports and defaults.
