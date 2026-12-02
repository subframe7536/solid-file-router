# SSG Guide

Build-time prerendering through the Solid start request handler.

## Setup

Enable start SSR mode and add `ssg` to `fileRouter`:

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

Start mode requires an app root — `src/App.tsx` (or `start.app`):

```tsx
// src/App.tsx
import { createFileRouter } from 'solid-file-router'

const Router = createFileRouter()

export default function App() {
  return <Router>{(props) => <>{props.children}</>}</Router>
}
```

`ssg: true` enables all defaults; pass `SsgOptions` to override. Build with
`vite build --config vite.ssg.config.ts`. After the server bundle is built,
the plugin collects all static manifest routes, calls the built
`dist/server/server.js`'s `handleRequest` in-process, and writes one HTML file
per route. The SSR build is emitted without code splitting so lazy route
chunks share the server's runtime singletons.

## Output mapping

| Route                | File                        |
| -------------------- | --------------------------- |
| `/`                  | `index.html`                |
| `/about`             | `about.html`                |
| `/docs` and `/docs/` | `docs.html`                 |
| `/docs/intro`        | `docs/intro.html`           |
| (unmatched)          | `404.html` — always emitted |

Routes are normalized before prerendering (trailing slashes removed), so an
`index` route such as `docs/index.tsx` (`/docs/`) is written to `docs.html`.
Configure your static host to serve `x.html` for `/x` and `/x/` (most do for
`/x`; check trailing-slash handling).

Dynamic (`:param`) and splat (`*x`) routes are skipped automatically; emit them
explicitly through `routes`. The crawl also follows same-origin links in
rendered pages (`crawlLinks`, default on), so linked dynamic pages are
prerendered without seeding.

## Announcing pages

`announceRoutes()` tells the crawl which pages exist over the `x-prerender`
hint header — call it during server render, e.g. in the app root. It reads
the ambient request event and only writes the header for crawler requests:

```tsx
// src/App.tsx
import { announceRoutes, createFileRouter } from 'solid-file-router'

const Router = createFileRouter()
export default () => {
  announceRoutes() // manifest static routes; extra paths merged
  return <Router>{(props) => <>{props.children}</>}</Router>
}
```

`announceRoutes(extraPaths, { header })` merges additional paths (dynamic
routes expanded by the app); `header` must match `ssg.hintHeader` if
customized. For non-start handlers, the lower-level `announcePages(request,
headers, paths)` is re-exported from `prerender-crawler/announce`.

## Options

```ts
fileRouter({
  ssg: {
    enable: true, // default; 'build-only' skips the preview fallback, false disables SSG
    // all static routes by default; array or (routes) => routes
    routes: (routes) => [...routes, '/blog/1'],
    concurrency: 4, // default 4
    outDir: 'dist/client', // default
  },
})
```

Every other `prerender-crawler` option (`crawlLinks`, `retries`,
`integrations`, `hintHeader`, `emitPages`, ...) passes through; see
[SSG options](reference.md#ssg-options).

### Custom server entry

`serverEntry` is the escape hatch for non-start builds. It must point at a
**built JavaScript module** — it is loaded with Node's native `import()`, so
`.ts`/`.tsx` sources do not work — and is resolved against the Vite root. The
module exports either `handleRequest` or a default object with `fetch`:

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

The handler returns a `Response` or an HTML string. Without `serverEntry`, the
plugin loads `server/server.js` next to `outDir` (`dist/server/server.js`).

## Head and metadata

`route.metadata` becomes `useHead` calls — prerendered HTML already contains
`<title>`, canonical links, and meta tags — head content is owned by `useHead`.

## Preview fallback

`vite preview` serves prerendered pages and returns `404.html` with status 404
for misses — including dynamic routes that were never prerendered. The
middleware registers before Vite's internal fallbacks so a SSG preview behaves
like a static host:

- Only requests that accept `text/html` are handled; assets fall through.
- URLs are decoded and mapped like the output table (`/x` and `/x/` →
  `x.html`), and the Vite `base` is stripped first (requests outside `base`
  fall through).
- Files outside `outDir` are never read; malformed URLs fall through to the
  next middleware.

`enable: 'build-only'` prerenders without installing the preview fallback.
