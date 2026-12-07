import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { defineMdastPlugin } from 'satteri'
import { describe, expect, it, vi } from 'vitest'

import { createMdxIntegration, createMdxPlugin, isCompilableMarkdownId } from '../src/mdx/plugin'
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

type TransformHook = { handler: (code: string, id: string) => Promise<string | undefined> }

interface FakeServer {
  server: unknown
  emit: (event: string, file: string) => void
  invalidateModule: ReturnType<typeof vi.fn<(mod: { id: string }) => void>>
  reloadModule: ReturnType<typeof vi.fn<(mod: { id: string }) => Promise<void>>>
}

function createFakeServer(moduleIds: ReadonlyArray<string>): FakeServer {
  const listeners = new Map<string, Array<(file: string) => void>>()
  const invalidateModule = vi.fn<(mod: { id: string }) => void>()
  const reloadModule = vi.fn<(mod: { id: string }) => Promise<void>>(async () => {})
  const server = {
    watcher: {
      on(event: string, listener: (file: string) => void) {
        listeners.set(event, [...(listeners.get(event) ?? []), listener])
      },
    },
    environments: {
      client: {
        name: 'client',
        moduleGraph: {
          idToModuleMap: new Map(moduleIds.map((id) => [id, { id }])),
          invalidateModule,
        },
        reloadModule,
      },
    },
  }
  const emit = (event: string, file: string): void => {
    for (const listener of listeners.get(event) ?? []) {
      listener(file)
    }
  }
  return { server, emit, invalidateModule, reloadModule }
}

describe('compileMdx', () => {
  it('emits route/frontmatter exports and a default component without provider import by default', async () => {
    const { code } = await compileMdx(source, '/tmp/post.mdx')
    expect(code).toContain('export const route')
    expect(code).toContain('export const frontmatter')
    expect(code).toMatch(/export default \w+/)
    expect(code).not.toContain('createRoute')
    expect(code).not.toContain('useMDXComponents')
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

  it('keeps heading slugs identical between route-only extraction and full compile with explicit ids', async () => {
    const explicitSource = '# Usage {#custom}\n\n## Usage\n\n## Usage\n'
    const options = { features: { attributes: true }, headings: true } as const
    let loadHeadings: unknown
    let routeHeadings: unknown
    const { code } = await compileMdx(explicitSource, '/tmp/explicit.mdx', {
      ...options,
      extendLoad(doc) {
        loadHeadings = doc.headings
        return undefined
      },
    })
    await compileMdxRouteModule(explicitSource, '/tmp/explicit.mdx', {
      ...options,
      extendRoute(doc) {
        routeHeadings = doc.headings
        return undefined
      },
    })

    const expected = [
      { depth: 1, text: 'Usage', slug: 'custom' },
      { depth: 2, text: 'Usage', slug: 'usage-2' },
      { depth: 2, text: 'Usage', slug: 'usage-3' },
    ]
    expect(loadHeadings).toEqual(expected)
    expect(routeHeadings).toEqual(expected)
    expect(code.match(/id: "[^"]+"/g)).toEqual(['id: "custom"', 'id: "usage-2"', 'id: "usage-3"'])
  })

  it('picks generated identifiers that do not collide with extendLoad imports', async () => {
    const { code } = await compileMdx(source, '/tmp/post.mdx', {
      components: '/app/src/mdx-components.tsx',
      extendLoad: () => ({
        imports: ["import { __sfr_mdx_components, __sfr_mdx_content } from './taken'"],
        mdxContent: '<MDXContent {...props} components={components} />',
      }),
    })
    expect(code).toContain('useMDXComponents as __sfr_mdx_components_1 }')
    expect(code).toContain('const components = __sfr_mdx_components_1()')
    expect(code).toContain('const __sfr_mdx_content_1 = (props) =>')
    expect(code).toContain('export default __sfr_mdx_content_1')
  })

  it('wires mdx.components as static providerImportSource for both MDX and extendLoad', async () => {
    const { code } = await compileMdx(source, '/tmp/post.mdx', {
      components: '/app/src/mdx-components.tsx',
      extendLoad: () => ({
        mdxContent: '<MDXContent {...props} components={components} />',
      }),
    })
    expect(code).toContain('"/app/src/mdx-components.tsx"')
    expect(code).not.toContain(
      "useMDXComponents as __sfr_mdx_components } from 'solid-file-router/mdx'",
    )
  })

  it('auto-discovers src/mdx-components.tsx in createMdxPlugin', async () => {
    const tempRoot = await mkdtemp(join(tmpdir(), 'sfr-mdx-components-'))
    try {
      await mkdir(join(tempRoot, 'src'), { recursive: true })
      const componentsFile = join(tempRoot, 'src', 'mdx-components.tsx')
      await writeFile(componentsFile, 'export function useMDXComponents(c = {}) { return c }\n')

      const plugin = createMdxPlugin({})
      const configResolved = plugin.configResolved as
        | ((config: { root: string }) => void)
        | undefined
      configResolved?.({ root: tempRoot })

      const transform = plugin.transform as {
        handler: (code: string, id: string) => Promise<string | undefined>
      }
      const out = await transform.handler(source, join(tempRoot, 'src', 'pages', 'post.mdx'))
      expect(out).toContain(componentsFile.replaceAll('\\', '/'))
    } finally {
      await rm(tempRoot, { recursive: true, force: true })
    }
  })

  it('exports headings (defaulting to []) and auto-injects wrapper props in jsx: false mode', async () => {
    const plain = await compileMdx(source, '/tmp/post.mdx')
    expect(plain.code).toContain('export const headings = []')
    expect(plain.code).toContain('export default MDXContent')

    const { code } = await compileMdx(
      headingsSource,
      '/tmp/headings.mdx',
      {
        components: '/app/src/mdx-components.tsx',
        headings: { minDepth: 2, maxDepth: 3 },
      },
      { path: 'guide/headings', routePath: '/guide/headings', sourcePath: '/tmp/headings.mdx' },
    )
    expect(code).toContain("import { jsx as __sfr_mdx_jsx } from 'solid-file-router/mdx'")
    expect(code).toContain(
      'const __sfr_mdx_content = (props) => __sfr_mdx_jsx(MDXContent, Object.assign({ frontmatter, headings, routePath: "/guide/headings", path: "guide/headings" }, props))',
    )
    expect(code).toContain('export const headings = [')
    expect(code).toContain('"slug": "with-icon"')
    expect(code).toContain('export default __sfr_mdx_content')
    expect(code).not.toContain('<MDXContent')
  })

  it('auto-injects wrapper props as native JSX in jsx: true mode', async () => {
    const { code } = await compileMdx(
      headingsSource,
      '/tmp/headings.mdx',
      {
        components: '/app/src/mdx-components.tsx',
        headings: true,
        jsx: true,
        extendLoad: () => ({
          imports: ["import apiDoc from 'virtual:api-doc/headings'"],
          wrapperProps: { sourcePath: 'docs/headings.mdx' },
          wrapperExprProps: { apiDoc: 'apiDoc' },
        }),
      },
      { path: 'guide/headings', routePath: '/guide/headings', sourcePath: '/tmp/headings.mdx' },
    )
    expect(code).not.toContain("from 'solid-file-router/mdx'")
    expect(code).toContain("import apiDoc from 'virtual:api-doc/headings'")
    expect(code).toContain(
      'const __sfr_mdx_content = (props) => <MDXContent frontmatter={frontmatter} headings={headings} routePath={"/guide/headings"} path={"guide/headings"} sourcePath={"docs/headings.mdx"} apiDoc={apiDoc} {...props} />',
    )
    expect(code).toContain('export default __sfr_mdx_content')
  })

  it('skips automatic wrapper injection when wrapper is false', async () => {
    const { code } = await compileMdx(
      source,
      '/tmp/post.mdx',
      {
        components: '/app/src/mdx-components.tsx',
        wrapper: false,
      },
      { path: 'post', routePath: '/post', sourcePath: '/tmp/post.mdx' },
    )
    expect(code).toContain('export default MDXContent')
    expect(code).not.toContain('__sfr_mdx_content')
  })

  it('serializes wrapperProps safely and reports invalid values with key path and source file', async () => {
    const { code } = await compileMdx(source, '/tmp/post.mdx', {
      extendLoad: () => ({
        wrapperProps: {
          meta: { count: 2, published: new Date('2026-01-01T00:00:00.000Z') },
          ['__proto__']: { safe: true },
        },
      }),
    })
    expect(code).toContain(
      'meta: { "count": 2, "published": new Date("2026-01-01T00:00:00.000Z") }',
    )
    expect(code).toContain('["__proto__"]: { "safe": true }')

    await expect(
      compileMdx(source, '/tmp/bad.mdx', {
        extendLoad: () => ({
          wrapperProps: { badNum: Number.POSITIVE_INFINITY },
        }),
      }),
    ).rejects.toThrow('Cannot serialize wrapperProps.badNum: non-finite number Infinity')

    const plugin = createMdxPlugin({
      extendLoad: () => ({
        wrapperProps: { badFn: () => {} },
      }),
    })
    const transform = plugin.transform as TransformHook
    await expect(transform.handler(source, '/tmp/bad-plugin.mdx')).rejects.toThrow(
      'Cannot serialize wrapperProps.badFn: unsupported function value',
    )
    await expect(transform.handler(source, '/tmp/bad-plugin.mdx')).rejects.toThrow(
      '(in /tmp/bad-plugin.mdx)',
    )
  })

  it('avoids identifier collisions with extendLoad imports and wrapperExprProps', async () => {
    const { code } = await compileMdx(source, '/tmp/post.mdx', {
      extendLoad: () => ({
        imports: ["import { __sfr_mdx_content, __sfr_mdx_jsx } from './taken'"],
        wrapperExprProps: {
          a: '__sfr_mdx_content',
          b: '__sfr_mdx_jsx',
        },
      }),
    })
    expect(code).toContain("import { jsx as __sfr_mdx_jsx_1 } from 'solid-file-router/mdx'")
    expect(code).toContain('const __sfr_mdx_content_1 = (props) => __sfr_mdx_jsx_1(MDXContent,')
    expect(code).toContain('a: __sfr_mdx_content, b: __sfr_mdx_jsx')
    expect(code).toContain('export default __sfr_mdx_content_1')
  })

  it('inherits extendRoute routeConfig into extendLoad and lets extendLoad override it', async () => {
    let seenRouteConfig: unknown
    const result = await compileMdx(
      source,
      '/tmp/post.mdx',
      {
        extendRoute: (doc) => ({
          metadata: { title: String(doc.frontmatter.title), description: 'From extendRoute' },
          info: { category: 'docs' } as any,
        }),
        extendLoad: (doc) => {
          seenRouteConfig = doc.routeConfig
          return {
            routeConfig: {
              draft: false,
            },
          }
        },
      },
      { path: 'post', routePath: '/post', sourcePath: '/tmp/post.mdx' },
    )
    expect(seenRouteConfig).toEqual({
      draft: true,
      info: { category: 'docs' },
      inherit: undefined,
      matchFilters: undefined,
      metadata: { title: 'Test Post', description: 'From extendRoute' },
    })
    expect(result.routeConfig.draft).toBe(false)
    expect(result.routeConfig.info).toEqual({ category: 'docs' })
    expect(result.routeConfig.metadata).toEqual({
      title: 'Test Post',
      description: 'From extendRoute',
    })
  })

  it('gives mdxContent precedence over wrapperProps and automatic wrapping', async () => {
    const { code } = await compileMdx(source, '/tmp/post.mdx', {
      components: '/app/src/mdx-components.tsx',
      extendLoad: () => ({
        wrapperProps: { ignored: true },
        wrapperExprProps: { alsoIgnored: 'foo' },
        mdxContent: '<section><MDXContent {...props} /></section>',
      }),
    })
    expect(code).toContain('return <section><MDXContent {...props} /></section>')
    expect(code).not.toContain('ignored')
    expect(code).not.toContain('alsoIgnored')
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

describe('createMdxPlugin module filtering', () => {
  it.each([
    ['/app/post.mdx', true],
    ['/app/README.MD', true],
    ['/app/post.mdx?pick=default&pick=%24css', true],
    ['/app/post.md?t=1700000000000', true],
    ['/app/post.md?import&v=abc123', true],
    ['/app/post.mdx?pick=route&lang.tsx', true],
    ['/app/README.md?raw', false],
    ['/app/README.md?url', false],
    ['/app/README.md?inline', false],
    ['/app/README.md?worker', false],
    ['/app/README.md?pick=default&raw', false],
    ['/app/post.mdx.ts', false],
  ])('isCompilableMarkdownId(%s) is %s', (id, expected) => {
    expect(isCompilableMarkdownId(id)).toBe(expected)
  })

  it('leaves ?raw and ?url markdown imports to other loaders', async () => {
    const plugin = createMdxPlugin({})
    const transform = plugin.transform as TransformHook
    const rawModule = 'export default "# Readme"'
    await expect(transform.handler(rawModule, '/app/README.md?raw')).resolves.toBeUndefined()
    await expect(
      transform.handler('export default "/README.md"', '/app/README.md?url'),
    ).resolves.toBeUndefined()
    await expect(transform.handler(source, '/app/post.mdx?pick=default')).resolves.toContain(
      'export default',
    )
  })
})

describe('createMdxPlugin components module resolution', () => {
  it('re-resolves an explicit mdx.components path created after startup', async () => {
    const tempRoot = await mkdtemp(join(tmpdir(), 'sfr-mdx-explicit-'))
    try {
      const plugin = createMdxPlugin({ components: 'src/custom-mdx.tsx' })
      ;(plugin.configResolved as (config: { root: string }) => void)({ root: tempRoot })
      const mdxId = join(tempRoot, 'src', 'pages', 'post.mdx').replaceAll('\\', '/')
      const fake = createFakeServer([mdxId, '/app/README.md?raw'])
      ;(plugin.configureServer as (server: unknown) => void)(fake.server)
      const transform = plugin.transform as TransformHook

      // Missing file: the specifier is passed through unresolved.
      expect(await transform.handler(source, mdxId)).toContain('"src/custom-mdx.tsx"')

      const componentsFile = join(tempRoot, 'src', 'custom-mdx.tsx')
      await mkdir(join(tempRoot, 'src'), { recursive: true })
      await writeFile(componentsFile, 'export function useMDXComponents(c = {}) { return c }\n')

      // Existence checks are cached until the watcher reports the new file.
      const otherId = join(tempRoot, 'src', 'pages', 'other.mdx')
      expect(await transform.handler(source, otherId)).toContain('"src/custom-mdx.tsx"')

      fake.emit('add', componentsFile)
      expect(fake.invalidateModule).toHaveBeenCalledTimes(1)
      expect(fake.invalidateModule).toHaveBeenCalledWith({ id: mdxId })
      expect(fake.reloadModule).toHaveBeenCalledWith({ id: mdxId })
      expect(await transform.handler(source, mdxId)).toContain(
        JSON.stringify(componentsFile.replaceAll('\\', '/')),
      )

      fake.emit('add', join(tempRoot, 'src', 'unrelated.tsx'))
      expect(fake.invalidateModule).toHaveBeenCalledTimes(1)
    } finally {
      await rm(tempRoot, { recursive: true, force: true })
    }
  })

  it('drops an auto-discovered components module when it is unlinked', async () => {
    const tempRoot = await mkdtemp(join(tmpdir(), 'sfr-mdx-unlink-'))
    try {
      await mkdir(join(tempRoot, 'src'), { recursive: true })
      const componentsFile = join(tempRoot, 'src', 'mdx-components.tsx')
      await writeFile(componentsFile, 'export function useMDXComponents(c = {}) { return c }\n')
      const plugin = createMdxPlugin({})
      ;(plugin.configResolved as (config: { root: string }) => void)({ root: tempRoot })
      const fake = createFakeServer([])
      ;(plugin.configureServer as (server: unknown) => void)(fake.server)
      const transform = plugin.transform as TransformHook
      const mdxId = join(tempRoot, 'post.mdx')

      expect(await transform.handler(source, mdxId)).toContain('mdx-components.tsx')
      await rm(componentsFile)
      fake.emit('unlink', componentsFile)
      expect(await transform.handler(source, mdxId)).not.toContain('mdx-components')
    } finally {
      await rm(tempRoot, { recursive: true, force: true })
    }
  })
})

describe('createMdxIntegration inline routes', () => {
  it('reports unserializable route data with the source file', async () => {
    const tempRoot = await mkdtemp(join(tmpdir(), 'sfr-mdx-inline-'))
    try {
      const file = join(tempRoot, 'post.mdx').replaceAll('\\', '/')
      await writeFile(file, '---\ninfo:\n  size: .inf\n---\n# Post\n')
      const { resolveInlineRoute } = createMdxIntegration({})
      await expect(
        resolveInlineRoute({ src: `virtual:sfr-mdx-route:${file}`, pick: ['route'] }),
      ).rejects.toThrow(`Cannot serialize route.info.size: non-finite number Infinity`)
      await expect(
        resolveInlineRoute({ src: `virtual:sfr-mdx-route:${file}`, pick: ['route'] }),
      ).rejects.toThrow(`(in ${file})`)
    } finally {
      await rm(tempRoot, { recursive: true, force: true })
    }
  })
})
