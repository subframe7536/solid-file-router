# SSG Prerendering

Build-time static HTML generation through the Solid Start request handler.

## Setup

Enable start SSR mode in `@solidjs/vite-plugin` and `ssg: true` (or an options
object) in `fileRouter()`:

```ts
// vite.ssg.config.ts
import solid from '@solidjs/vite-plugin'
import { fileRouter } from 'solid-file-router/plugin'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [
    solid({ start: true, ssr: true, extensions: ['.jsx', '.tsx', '.mdx'] }),
    fileRouter({ ssg: true }),
  ],
})
```

Provide `src/App.tsx` (required by start mode):

```tsx
// src/App.tsx
import { createFileRouter } from 'solid-file-router'

const Router = createFileRouter()

export default function App() {
  return <Router>{(props) => <>{props.children}</>}</Router>
}
```

Build with `vite build --config vite.ssg.config.ts`. After the server bundle is
built, the plugin invokes the built `dist/server/server.js` `handleRequest`
in-process and writes one HTML file per route. Head tags from `route.metadata`
are emitted via `useHead` into the prerendered HTML automatically.

## Output Mapping

| Route                | Emitted File                |
| -------------------- | --------------------------- |
| `/`                  | `index.html`                |
| `/about`             | `about.html`                |
| `/docs` and `/docs/` | `docs.html`                 |
| `/docs/intro`        | `docs/intro.html`           |
| (unmatched)          | `404.html` (always emitted) |

- Routes are normalized (trailing slashes stripped), so `docs/index.tsx` writes
  `docs.html`.
- Dynamic (`:param`) and splat (`*x`) routes are skipped automatically as seeds.
  Either list concrete paths in `ssg.routes`, announce them via
  `announceRoutes()`, or let `crawlLinks` (on by default) discover linked
  same-origin pages.

## Announcing Pages (`announceRoutes`)

Call `announceRoutes()` during server render (e.g. in `src/App.tsx`) to announce
static routes (plus optional app-expanded dynamic paths) via the `x-prerender`
hint header for crawler requests:

```tsx
// src/App.tsx
import { announceRoutes, createFileRouter } from 'solid-file-router'

const Router = createFileRouter()

export default function App() {
  announceRoutes(['/blog/1', '/blog/2'])
  return <Router>{(props) => <>{props.children}</>}</Router>
}
```

- No-op on the client, outside a request event, or for non-crawler requests.
- Pass `{ header }` if `ssg.hintHeader` is customized.
- For non-start handlers, `announcePages(request, headers, paths, options?)` is
  also exported from `solid-file-router`.

## `SsgOptions`

| Option        | Type                      | Default                        | Notes                                                              |
| ------------- | ------------------------- | ------------------------------ | ------------------------------------------------------------------ |
| `enable`      | `boolean \| 'build-only'` | `true`                         | `'build-only'` skips `vite preview` fallback; `false` disables SSG |
| `routes`      | `PrerenderRoutesSource`   | all static manifest routes     | `string[]` or `(staticRoutes) => string[] \| Promise<string[]>`    |
| `concurrency` | `number`                  | `4`                            | Max concurrent prerender requests                                  |
| `outDir`      | `string`                  | `'dist/client'`                | Resolved against the Vite root                                     |
| `serverEntry` | `string`                  | `<outDir>/../server/server.js` | Built JS module (resolved against Vite root) for non-start builds  |

All other `prerender-crawler` engine options pass through directly:
`crawlLinks` (default `true`), `retries`, `retryDelay`, `interval`,
`failOnError`, `emitPages`, `integrations` (`sitemap()`, `redirects()`,
`report()`), `keepQuery`, `redirectStubs`, `mode`, `buildId`, `hintHeader`,
`origin`, `onRendered`. (`autoSubfolderIndex` is fixed to `false`.)

```ts
fileRouter({
  ssg: {
    routes: (staticRoutes) => [...staticRoutes, '/blog/1'],
    concurrency: 4,
    outDir: 'dist/client',
  },
})
```

## Custom `serverEntry`

For non-start builds, point `serverEntry` at a **built JavaScript module**
(loaded with Node's native `import()` — `.ts`/`.tsx` sources do not work)
exporting either `handleRequest(request)` or `default { fetch(request) }`
returning a `Response` or HTML string:

```ts
// dist/server/entry.js (built output)
export async function handleRequest(request) {
  return new Response('<!doctype html>...', { headers: { 'content-type': 'text/html' } })
}
// or: export default { fetch: (request) => ... }
```

```ts
fileRouter({ ssg: { serverEntry: 'dist/server/entry.js' } })
```

## Preview Fallback

With `enable: true`, `vite preview` serves prerendered HTML like a static host:

- Maps `/x` and `/x/` → `x.html`, respecting Vite's `base`.
- Returns `404.html` with HTTP status `404` for unmatched HTML requests
  (including dynamic routes that were not prerendered).
- Assets and non-HTML requests fall through.
- Set `enable: 'build-only'` to disable the preview middleware.
