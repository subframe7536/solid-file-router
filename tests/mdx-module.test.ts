import { defineMdastPlugin } from 'satteri'
import { describe, expect, it, vi } from 'vitest'

import { compileMdx, compileMdxRouteModule } from '../src/mdx/router'
import { resolveMdxComponents } from '../src/mdx/runtime'

const source = `---
title: Test Post
draft: true
---

# Hello

World **bold** and [link](/docs).
`

const headingsSource = `---
title: Headings Guide
---

# Page Title

## Usage

### With \`icon\`

## Usage

###### Deep Heading
`

describe('compileMdx', () => {
  it('emits route/frontmatter exports and a default component', async () => {
    const { code } = await compileMdx(source, '/tmp/post.mdx')
    expect(code).toContain('export const route')
    expect(code).toContain('export const frontmatter')
    expect(code).toMatch(/export default \w+/)
    expect(code).not.toContain('createRoute')
    expect(code).not.toContain('<h1>')
  })

  it('parses frontmatter route config', async () => {
    const { routeConfig, frontmatter } = await compileMdx(source, '/tmp/post.mdx')
    expect(frontmatter.title).toBe('Test Post')
    expect(routeConfig.draft).toBe(true)
  })

  it('flattens static intrinsic tags to native JSX when jsx: true', async () => {
    const { code } = await compileMdx(source, '/tmp/post.mdx', { jsx: true })
    expect(code).toContain('<h1>{"Hello"}</h1>')
    expect(code).toContain('<strong>{"bold"}</strong>')
    expect(code).toContain('<a href="/docs">{"link"}</a>')
    expect(code).not.toContain('_components.h1')
    expect(code).not.toContain('_components.p')
    expect(code).not.toContain('_components.strong')
    expect(code).not.toContain('_components.a')
    expect(code).not.toContain('h1: "h1"')
    expect(code).not.toContain('resolveMdxComponents')
  })

  it('keeps overridden tags on _components and wraps with resolveMdxComponents', async () => {
    const { code } = await compileMdx(source, '/tmp/post.mdx', {
      jsx: { overrides: ['a'] },
    })
    expect(code).toContain('<h1>{"Hello"}</h1>')
    expect(code).toContain('<strong>{"bold"}</strong>')
    expect(code).toContain('<_components.a href="/docs">{"link"}</_components.a>')
    expect(code).not.toContain('_components.h1')
    expect(code).not.toContain('_components.p')
    expect(code).toContain('resolveMdxComponents')

    const customA = (): null => null
    const resolved = resolveMdxComponents({ a: 'a', custom: customA })
    expect(typeof resolved.a).toBe('function')
    expect(resolved.custom).toBe(customA)
  })

  it('prepends extra imports from extendLoad with and without mdxContent', async () => {
    const wrapped = await compileMdx(source, '/tmp/post.mdx', {
      extendLoad: () => ({
        imports: [
          "import { Layout } from './layout'",
          '   ',
          "import apiDoc from 'virtual:api-doc/button'",
        ],
        mdxContent: '<Layout apiDoc={apiDoc}><MDXContent {...props} /></Layout>',
      }),
    })
    expect(wrapped.code).toContain("import { Layout } from './layout'")
    expect(wrapped.code).toContain("import apiDoc from 'virtual:api-doc/button'")
    expect(wrapped.code).toContain('<Layout apiDoc={apiDoc}><MDXContent {...props} /></Layout>')

    const plain = await compileMdx(source, '/tmp/post.mdx', {
      extendLoad: () => ({
        imports: ["import './side-effect.css'"],
      }),
    })
    expect(plain.code.startsWith("import './side-effect.css'")).toBe(true)
  })

  it('extracts headings from h1 to h6 by default when headings is true', async () => {
    let seenHeadings: unknown
    await compileMdx(headingsSource, '/tmp/headings.mdx', {
      headings: true,
      extendLoad(doc) {
        seenHeadings = doc.headings
        return undefined
      },
    })

    expect(seenHeadings).toEqual([
      { depth: 1, text: 'Page Title', slug: 'page-title' },
      { depth: 2, text: 'Usage', slug: 'usage' },
      { depth: 3, text: 'With icon', slug: 'with-icon' },
      { depth: 2, text: 'Usage', slug: 'usage-2' },
      { depth: 6, text: 'Deep Heading', slug: 'deep-heading' },
    ])
  })

  it('extracts headings and injects matching id attributes when headings is enabled', async () => {
    let seenHeadings: unknown
    const { code } = await compileMdx(headingsSource, '/tmp/headings.mdx', {
      headings: { minDepth: 2, maxDepth: 5 },
      extendLoad(doc) {
        seenHeadings = doc.headings
        return undefined
      },
    })

    expect(seenHeadings).toEqual([
      { depth: 2, text: 'Usage', slug: 'usage' },
      { depth: 3, text: 'With icon', slug: 'with-icon' },
      { depth: 2, text: 'Usage', slug: 'usage-2' },
    ])
    expect(code).toContain('id: "page-title"')
    expect(code).toContain('id: "usage"')
    expect(code).toContain('id: "with-icon"')
    expect(code).toContain('id: "usage-2"')
  })
})

describe('compileMdxRouteModule', () => {
  it('emits only route-facing exports', async () => {
    const { code } = await compileMdxRouteModule(source, '/tmp/post.mdx')
    expect(code).toContain('export const route')
    expect(code).toContain('export const frontmatter')
    expect(code).not.toContain('export default')
    expect(code).not.toContain('MDXContent')
  })

  it('uses extendRoute without running extendLoad or full mdast compilation', async () => {
    const extendLoad = vi.fn<() => undefined>(() => undefined)
    const extendRoute = vi.fn<() => { info: { title: string } }>(() => ({
      info: { title: 'Fast Route' } as any,
    }))
    const mdastPlugin = vi.fn<() => ReturnType<typeof defineMdastPlugin>>(() =>
      defineMdastPlugin({ name: 'unused', heading() {} }),
    )

    const { code, routeConfig, frontmatter } = await compileMdxRouteModule(
      source,
      '/tmp/post.mdx',
      {
        extendLoad,
        extendRoute,
        mdastPlugins: [mdastPlugin],
      },
    )

    expect(extendRoute).toHaveBeenCalledTimes(1)
    expect(extendLoad).not.toHaveBeenCalled()
    expect(mdastPlugin).not.toHaveBeenCalled()
    expect(frontmatter.title).toBe('Test Post')
    expect(routeConfig.draft).toBe(true)
    expect(routeConfig.info).toEqual({ title: 'Fast Route' })
    expect(code).toContain('"Fast Route"')
  })

  it('extracts identical headings in extendRoute without running full compilation', async () => {
    const extendLoad = vi.fn<() => undefined>(() => undefined)
    let routeHeadings: unknown

    const { routeConfig } = await compileMdxRouteModule(headingsSource, '/tmp/headings.mdx', {
      headings: { minDepth: 2, maxDepth: 5 },
      extendLoad,
      extendRoute(doc) {
        routeHeadings = doc.headings
        return { info: { sections: doc.headings } as any }
      },
    })

    expect(extendLoad).not.toHaveBeenCalled()
    expect(routeHeadings).toEqual([
      { depth: 2, text: 'Usage', slug: 'usage' },
      { depth: 3, text: 'With icon', slug: 'with-icon' },
      { depth: 2, text: 'Usage', slug: 'usage-2' },
    ])
    expect(routeConfig.info).toEqual({ sections: routeHeadings })
  })
})
