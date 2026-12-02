import { describe, expect, it, vi } from 'vitest'

vi.mock('@solidjs/router', () => ({
  createRouter: () => {
    const instance = Object.assign(() => null, { routes: [], config: {} })
    // Mirrors @solidjs/router: `paths` is a lazy, non-enumerable getter.
    Object.defineProperty(instance, 'paths', {
      get: () => ({ blog: (id: string) => `/blog/${id}` }),
    })
    return instance
  },
}))

vi.mock('@solidjs/router/fs', () => ({
  fileRoutes: <T>(entries: T): T => entries,
}))

vi.mock('virtual:routes', () => ({ default: [], pageRoutes: [] }))

describe('createFileRouter', () => {
  it('forwards the non-enumerable paths getter of the base router', async () => {
    const { createFileRouter } = await import('../src/index')
    const Router = createFileRouter()
    expect(Router.paths).toBeDefined()
    // The repo program registers the playground manifest; this mock has its own shape.
    const paths = Router.paths as unknown as { blog: (id: string) => string }
    expect(paths.blog('1')).toBe('/blog/1')
    expect(Router.routes).toEqual([])
  })
})
