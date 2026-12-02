import { mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import {
  createPreviewFallbackMiddleware,
  createSsgPlugin,
  getPrerenderAssetFileName,
  normalizeRoutePath,
  resolvePrerenderedFile,
  staticPathsOf,
} from '../src/ssg'

describe('getPrerenderAssetFileName', () => {
  it.each([
    ['/', 'index.html'],
    ['/about', 'about.html'],
    ['/blog/', 'blog.html'],
    ['/docs/guide', 'docs/guide.html'],
  ])('%s -> %s', (route, file) => {
    expect(getPrerenderAssetFileName(route)).toBe(file)
  })
})

describe('normalizeRoutePath', () => {
  it('rejects non-slash paths', () => {
    expect(() => normalizeRoutePath('about')).toThrow(/must start with \//)
  })
  it('strips trailing slashes except root', () => {
    expect(normalizeRoutePath('/a/')).toBe('/a')
    expect(normalizeRoutePath('/')).toBe('/')
  })
})

describe('staticPathsOf', () => {
  it('strips groups and drops dynamic/segment paths', () => {
    expect(
      staticPathsOf([
        '/(app)',
        '/(app)/',
        '/(app)/about',
        '/(app)/blog/:id',
        '/(app)/*404',
        '/(app)/docs/*rest',
        '/(app)/x/-y',
      ]),
    ).toEqual(['/', '/about', '/x/-y'])
  })
})

describe('resolvePrerenderedFile', () => {
  const out = join(tmpdir(), 'sfr-out')

  it('maps routes to emitted files, trailing slash included', () => {
    expect(resolvePrerenderedFile(out, '/')).toBe(join(out, 'index.html'))
    expect(resolvePrerenderedFile(out, '/blog?x=1')).toBe(join(out, 'blog.html'))
    expect(resolvePrerenderedFile(out, '/blog/')).toBe(join(out, 'blog.html'))
    expect(resolvePrerenderedFile(out, '/caf%C3%A9')).toBe(join(out, 'café.html'))
  })

  it('never resolves outside outDir', () => {
    expect(resolvePrerenderedFile(out, '/../../secret')).toBe(join(out, 'secret.html'))
    expect(resolvePrerenderedFile(out, '/..%2f..%2fsecret')).toBeUndefined()
    expect(resolvePrerenderedFile(out, '/a/%2e%2e/%2e%2e/%2e%2e/secret')).toBe(
      join(out, 'secret.html'),
    )
  })

  it('rejects malformed URLs without throwing', () => {
    expect(resolvePrerenderedFile(out, '/%E0%A4%A')).toBeUndefined()
    expect(() => resolvePrerenderedFile(out, '*')).not.toThrow()
  })

  it('strips the Vite base and ignores URLs outside it', () => {
    expect(resolvePrerenderedFile(out, '/app/about', '/app/')).toBe(join(out, 'about.html'))
    expect(resolvePrerenderedFile(out, '/app', '/app/')).toBe(join(out, 'index.html'))
    expect(resolvePrerenderedFile(out, '/other', '/app/')).toBeUndefined()
  })
})

describe('createPreviewFallbackMiddleware', () => {
  it('serves x.html for /x/ and never reads files outside outDir', async () => {
    const root = join(tmpdir(), `sfr-test-${Date.now()}-${Math.random().toString(36).slice(2)}`)
    const dir = join(root, 'dist/client')
    await mkdir(dir, { recursive: true })
    try {
      await writeFile(join(root, 'secret.html'), 'SECRET')
      await writeFile(join(dir, 'blog.html'), 'BLOG')
      await writeFile(join(dir, '404.html'), 'NOT FOUND')
      const middleware = createPreviewFallbackMiddleware(dir)
      const request = async (url: string): Promise<string> => {
        let body = ''
        let status = 200
        let nextCalled = false
        await middleware(
          { url, headers: { accept: 'text/html' } },
          {
            setHeader: () => {},
            get statusCode() {
              return status
            },
            set statusCode(value: number) {
              status = value
            },
            end: (content?: string) => {
              body = content ?? ''
            },
          },
          () => {
            nextCalled = true
          },
        )
        return nextCalled ? 'next' : `${status} ${body}`
      }
      expect(await request('/blog/')).toBe('200 BLOG')
      expect(await request('/../../secret')).toBe('404 NOT FOUND')
      expect(await request('/..%2f..%2fsecret')).toBe('next')
      expect(await request('/%E0%A4%A')).toBe('next')
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  it('serves prerendered file without falling through to 404', async () => {
    const dir = join(tmpdir(), `sfr-test-${Date.now()}-${Math.random().toString(36).slice(2)}`)
    await mkdir(dir, { recursive: true })
    try {
      await writeFile(join(dir, 'about.html'), '<h1>About</h1>')
      await writeFile(join(dir, '404.html'), '<h1>404</h1>')

      const middleware = createPreviewFallbackMiddleware(dir)
      const headers: Record<string, string> = {}
      const statusCode = 200
      let body = ''
      let nextCalled = false

      const req = {
        url: '/about',
        headers: { accept: 'text/html,application/xhtml+xml' },
      }
      const res = {
        setHeader: (name: string, value: string) => {
          headers[name] = value
        },
        statusCode,
        end: (content?: string) => {
          body = content ?? ''
        },
      }

      await middleware(req, res, () => {
        nextCalled = true
      })

      expect(headers['content-type']).toBe('text/html')
      expect(body).toBe('<h1>About</h1>')
      expect(res.statusCode).toBe(200)
      expect(nextCalled).toBe(false)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('serves 404.html for missing routes', async () => {
    const dir = join(tmpdir(), `sfr-test-${Date.now()}-${Math.random().toString(36).slice(2)}`)
    await mkdir(dir, { recursive: true })
    try {
      await writeFile(join(dir, '404.html'), '<h1>404 Not Found</h1>')

      const middleware = createPreviewFallbackMiddleware(dir)
      const headers: Record<string, string> = {}
      let body = ''
      let nextCalled = false

      const req = {
        url: '/missing',
        headers: { accept: 'text/html' },
      }
      const res = {
        statusCode: 200,
        setHeader: (name: string, value: string) => {
          headers[name] = value
        },
        end: (content?: string) => {
          body = content ?? ''
        },
      }

      await middleware(req, res, () => {
        nextCalled = true
      })

      expect(headers['content-type']).toBe('text/html')
      expect(body).toBe('<h1>404 Not Found</h1>')
      expect(res.statusCode).toBe(404)
      expect(nextCalled).toBe(false)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('calls next for non-HTML requests', async () => {
    const middleware = createPreviewFallbackMiddleware('/nonexistent')
    let nextCalled = false

    await middleware(
      { url: '/api', headers: { accept: 'application/json' } },
      {
        setHeader: () => {},
        statusCode: 200,
        end: () => {},
      },
      () => {
        nextCalled = true
      },
    )

    expect(nextCalled).toBe(true)
  })
})

describe('createSsgPlugin enable option', () => {
  const applyOf = (
    plugin: ReturnType<typeof createSsgPlugin>,
  ): ((
    config: Record<string, unknown>,
    env: { command: 'build' | 'serve'; mode: string },
  ) => boolean) =>
    plugin.apply as (
      config: Record<string, unknown>,
      env: { command: 'build' | 'serve'; mode: string },
    ) => boolean

  it('defaults to active in both build and serve/preview when options are provided', () => {
    const apply = applyOf(createSsgPlugin({}))
    expect(apply({}, { command: 'build', mode: 'production' })).toBe(true)
    expect(apply({}, { command: 'serve', mode: 'development' })).toBe(true)
  })

  it('disables plugin completely when enable is false', () => {
    const apply = applyOf(createSsgPlugin({ enable: false }))
    expect(apply({}, { command: 'build', mode: 'production' })).toBe(false)
    expect(apply({}, { command: 'serve', mode: 'development' })).toBe(false)
  })

  it('activates only on build when enable is build-only', () => {
    const plugin = createSsgPlugin({ enable: 'build-only' })
    const apply = applyOf(plugin)
    expect(apply({}, { command: 'build', mode: 'production' })).toBe(true)
    expect(apply({}, { command: 'serve', mode: 'development' })).toBe(false)

    let used = false
    ;(plugin.configurePreviewServer as (server: any) => void)({
      middlewares: {
        use: () => {
          used = true
        },
      },
    })
    expect(used).toBe(false)
  })
})
