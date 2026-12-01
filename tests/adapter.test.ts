import type { Component } from 'solid-js'
import { describe, expect, it } from 'vitest'

import { adaptFileRoutes, collectRouteMeta, defineRoute, mergeRouteMetadata } from '../src/route'

const comp = (name: string): Component => {
  const c = (): null => null
  Object.defineProperty(c, 'name', { value: name })
  return c
}

const tree = () =>
  [
    {
      path: '/',
      component: comp('App'),
      loadingComponent: comp('AppLoading'),
      errorComponent: comp('AppError'),
      children: [
        { path: '/', component: comp('Index'), info: { name: 'index' } },
        { path: '/about', component: comp('About'), metadata: { title: 'About' } },
        {
          path: '/blog',
          component: comp('BlogLayout'),
          loadingComponent: comp('BlogLoading'),
          children: [
            { path: '/:id', component: comp('Post') },
            {
              path: '/plain',
              component: comp('Plain'),
              inherit: { loading: false },
            },
          ],
        },
        { path: '/draft', component: comp('Draft'), draft: true },
      ],
    },
  ] as const

describe('adaptFileRoutes', () => {
  it('wraps components with inherited boundaries', () => {
    const { routes } = adaptFileRoutes(tree() as any)
    const app = routes[0]!
    expect(app.component).not.toBe(tree()[0].component)
    const index = (app.children as Array<any>)[0]
    const blog = (app.children as Array<any>)[2]
    const post = blog.children[0]
    // every component is wrapped (boundaries inherited from ancestors)
    for (const entry of [index, blog, post]) {
      expect(entry.component).not.toBeUndefined()
    }
    // sfr extension keys are stripped from the definition
    expect(index.loadingComponent).toBeUndefined()
    expect(index.inherit).toBeUndefined()
    expect(index.draft).toBeUndefined()
  })

  it('collects routeInfo and routeMetadata by stripped path', () => {
    const { routeInfo, routeMetadata } = adaptFileRoutes(tree() as any)
    expect(routeInfo['/']).toEqual({ name: 'index' })
    expect(routeMetadata['/about']).toEqual({ title: 'About' })
  })

  it('keeps draft routes during development', () => {
    const { routes } = adaptFileRoutes(tree() as any)
    const draft = (routes[0]!.children as Array<any>).find((r) => r.path === '/draft')
    expect(draft).toBeDefined()
  })

  it('respects inherit: false shape on leaf routes', () => {
    const { routes } = adaptFileRoutes([
      {
        path: '/',
        loadingComponent: comp('L'),
        children: [
          { path: '/x', component: comp('X'), inherit: false },
          { path: '/y', component: comp('Y') },
        ],
      },
    ] as any)
    expect(routes[0]!.children).toHaveLength(2)
  })

  it('collects routeInfo and routeMetadata without wrapping components via collectRouteMeta', () => {
    const { routeInfo, routeMetadata } = collectRouteMeta(tree() as any)
    expect(routeInfo['/']).toEqual({ name: 'index' })
    expect(routeMetadata['/about']).toEqual({ title: 'About' })
  })

  it('inherits and merges route metadata by key across nested routes', () => {
    const nested = [
      {
        path: '/',
        component: comp('App'),
        metadata: {
          title: 'Site',
          description: 'Site description',
          meta: [
            { property: 'og:site_name', content: 'Moraine' },
            { property: 'og:image', content: '/og.png' },
            { property: 'og:title', content: 'Site' },
          ],
          links: [{ rel: 'alternate', href: '/rss.xml' }],
        },
        children: [
          {
            path: '/docs',
            component: comp('Docs'),
            metadata: {
              title: 'Docs | Site',
              canonical: 'https://example.com/docs',
              meta: [{ property: 'og:title', content: 'Docs | Site' }],
              links: [{ rel: 'alternate', href: '/docs.md' }],
            },
          },
          {
            path: '/isolated',
            component: comp('Isolated'),
            inherit: { metadata: false },
            metadata: { title: 'Isolated' },
          },
        ],
      },
    ] as const

    const adapted = adaptFileRoutes(nested as any)
    const collected = collectRouteMeta(nested as any)

    const expectedDocs = {
      title: 'Docs | Site',
      description: 'Site description',
      canonical: 'https://example.com/docs',
      meta: [
        { property: 'og:site_name', content: 'Moraine' },
        { property: 'og:image', content: '/og.png' },
        { property: 'og:title', content: 'Docs | Site' },
      ],
      links: [
        { rel: 'alternate', href: '/rss.xml' },
        { rel: 'alternate', href: '/docs.md' },
      ],
    }

    expect(adapted.routeMetadata['/docs']).toEqual(expectedDocs)
    expect(collected.routeMetadata['/docs']).toEqual(expectedDocs)
    expect(adapted.routeMetadata['/isolated']).toEqual({ title: 'Isolated' })
    expect(collected.routeMetadata['/isolated']).toEqual({ title: 'Isolated' })
  })
})

describe('mergeRouteMetadata', () => {
  it('overrides matching meta keys and canonical link while keeping distinct entries', () => {
    const merged = mergeRouteMetadata(
      {
        title: 'Base',
        canonical: 'https://example.com/',
        meta: [
          { name: 'twitter:card', content: 'summary_large_image' },
          { name: 'twitter:title', content: 'Base' },
        ],
        links: [
          { rel: 'canonical', href: 'https://example.com/' },
          { rel: 'icon', href: '/favicon.ico' },
        ],
      },
      {
        title: 'Child',
        canonical: 'https://example.com/child',
        meta: [{ name: 'twitter:title', content: 'Child' }],
        links: [{ rel: 'canonical', href: 'https://example.com/child' }],
      },
    )

    expect(merged).toEqual({
      title: 'Child',
      canonical: 'https://example.com/child',
      meta: [
        { name: 'twitter:card', content: 'summary_large_image' },
        { name: 'twitter:title', content: 'Child' },
      ],
      links: [
        { rel: 'icon', href: '/favicon.ico' },
        { rel: 'canonical', href: 'https://example.com/child' },
      ],
    })
  })
})

describe('defineRoute', () => {
  it('is an identity helper', () => {
    const config = defineRoute({ draft: true, metadata: { title: 't' } })
    expect(config.draft).toBe(true)
  })
})
