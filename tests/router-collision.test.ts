import { mkdtempSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { DefaultFileSystemRouter } from '../src/convention'
import { normalizePath } from '../src/fs'

function componentOf(router: DefaultFileSystemRouter, path: string): string | undefined {
  const entry = router.routes.find((route) => route.path === path)
  return (entry?.$component as { src: string } | undefined)?.src.split('/').pop()
}

describe('duplicate route paths', () => {
  let dir: string
  let warn: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    dir = normalizePath(mkdtempSync(join(tmpdir(), 'sfr-dup-')))
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  })

  afterEach(() => {
    warn.mockRestore()
    rmSync(dir, { recursive: true, force: true })
  })

  function page(name: string): string {
    const file = `${dir}/${name}`
    writeFileSync(file, 'export default function Page() { return null }')
    return file
  }

  it('picks the smallest source deterministically and warns', async () => {
    page('about.tsx')
    page('about.index.tsx')
    page('_app.tsx')
    page('_layout.tsx')
    const router = new DefaultFileSystemRouter({ dir, extensions: ['tsx'] })
    await router.getRoutes()

    expect(router.routes.map((route) => route.path)).toEqual(['/(app)', '/(app)/about'])
    expect(componentOf(router, '/(app)/about')).toBe('about.index.tsx')
    expect(componentOf(router, '/(app)')).toBe('_app.tsx')
    expect(warn).toHaveBeenCalledTimes(2)
    expect(String(warn.mock.calls[0]?.[0])).toContain('defined by multiple files')
  })

  it('promotes the next file when the winner is removed, and ignores shadowed removals', async () => {
    page('about.tsx')
    const winner = page('about.index.tsx')
    const router = new DefaultFileSystemRouter({ dir, extensions: ['tsx'] })
    await router.getRoutes()
    expect(componentOf(router, '/(app)/about')).toBe('about.index.tsx')

    unlinkSync(winner)
    router.removeRoute(winner)
    expect(componentOf(router, '/(app)/about')).toBe('about.tsx')

    page('about.index.tsx')
    await router.addRoute(`${dir}/about.index.tsx`)
    unlinkSync(`${dir}/about.tsx`)
    router.removeRoute(`${dir}/about.tsx`)
    expect(componentOf(router, '/(app)/about')).toBe('about.index.tsx')
  })

  it('is independent of add order', async () => {
    const router = new DefaultFileSystemRouter({ dir, extensions: ['tsx'] })
    await router.addRoute(page('about.tsx'))
    await router.addRoute(page('about.index.tsx'))
    expect(componentOf(router, '/(app)/about')).toBe('about.index.tsx')
    expect(router.routes).toHaveLength(1)
  })
})
