import { afterEach, describe, expect, it, vi } from 'vitest'

describe('mDX frontmatter without the optional yaml peer', () => {
  afterEach(() => {
    vi.doUnmock('yaml')
    vi.resetModules()
  })

  it('surfaces the install hint as the primary error message', async () => {
    vi.resetModules()
    vi.doMock('yaml', () => {
      throw new Error("Cannot find package 'yaml'")
    })
    const { parseMdxFrontmatter } = await import('../src/mdx/frontmatter')

    const parsing = parseMdxFrontmatter({ kind: 'yaml', value: 'title: Guide' })
    await expect(parsing).rejects.toThrow(
      'YAML frontmatter requires the optional `yaml` package. Install it with `pnpm add -D yaml`.',
    )
    await expect(parsing).rejects.not.toThrow('Failed to parse YAML frontmatter')
  })

  it('retries loading yaml after a failed attempt', async () => {
    vi.resetModules()
    vi.doMock('yaml', () => {
      throw new Error("Cannot find package 'yaml'")
    })
    const { parseMdxFrontmatter } = await import('../src/mdx/frontmatter')
    await expect(parseMdxFrontmatter({ kind: 'yaml', value: 'a: 1' })).rejects.toThrow(
      'requires the optional `yaml` package',
    )

    vi.doUnmock('yaml')
    await expect(parseMdxFrontmatter({ kind: 'yaml', value: 'a: 1' })).resolves.toMatchObject({
      data: { a: 1 },
    })
  })
})
