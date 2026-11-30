import { createComponent, renderToString } from '@solidjs/web'
import type { JSX } from '@solidjs/web'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@solidjs/router', () => ({
  createRouter: () => (props: { children?: () => JSX.Element }) => props.children?.(),
}))

vi.mock('@solidjs/router/fs', () => ({
  fileRoutes: <T>(entries: T): T => entries,
}))

vi.mock('virtual:routes', () => {
  const pageRoutes = [
    {
      path: '/',
      component: (): null => null,
      info: { source: 'default-manifest' },
      metadata: { title: 'Default Manifest' },
    },
  ]
  return {
    default: [{ path: '/' }],
    pageRoutes,
  }
})

describe('routeDataContext runtime and HMR stability', () => {
  it('falls back to getRouteInfo and getRouteMetadata outside Router without throwing ContextNotFoundError', async () => {
    vi.resetModules()
    const { getRouteInfo, getRouteMetadata, useRouteInfo, useRouteMetadata } =
      await import('../src/index')

    let info: unknown
    let metadata: unknown
    const html = renderToString(() => {
      info = useRouteInfo()
      metadata = useRouteMetadata()
      return 'ok'
    })

    expect(html).toContain('ok')
    expect(info).toEqual(getRouteInfo())
    expect(metadata).toEqual(getRouteMetadata())
    expect((info as Record<string, unknown>)['/']).toEqual({ source: 'default-manifest' })
  })

  it('resolves RouteDataContext across separate module evaluations (Vite ?t= soft invalidation)', async () => {
    vi.resetModules()
    const first = await import('../src/index')
    const Router = first.createFileRouter({
      routes: [
        {
          path: '/hmr',
          component: (): null => null,
          info: { tag: 'active-router' },
          metadata: { title: 'Active Router' },
        },
      ] as any,
    })

    vi.resetModules()
    const reloaded = await import('../src/index')

    let infoFromReloaded: unknown
    let metadataFromReloaded: unknown
    const Child = (): string => {
      infoFromReloaded = reloaded.useRouteInfo()
      metadataFromReloaded = reloaded.useRouteMetadata()
      return 'hydrated'
    }

    const html = renderToString(() =>
      createComponent(Router, {
        children: () => createComponent(Child, {}),
      }),
    )

    expect(html).toContain('hydrated')
    expect((infoFromReloaded as Record<string, unknown>)['/hmr']).toEqual({ tag: 'active-router' })
    expect((metadataFromReloaded as Record<string, unknown>)['/hmr']).toEqual({
      title: 'Active Router',
    })
  })
})
