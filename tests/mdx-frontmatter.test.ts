import { mdxToJs } from 'satteri'
import { describe, expect, it } from 'vitest'

import {
  extractMdxFrontmatterBlock,
  parseMdxFrontmatter,
  serializeJavaScriptValue,
} from '../src/mdx/frontmatter'
import { compileMdxRouteDocument, extractMdxRouteData } from '../src/mdx/router'

const FENCE_CASES: Record<string, string> = {
  plain: '---\ndraft: true\n---\n# x',
  bom: '\uFEFF---\ndraft: true\n---\n# x',
  trailingSpaceOpen: '--- \ndraft: true\n---\n# x',
  trailingSpaceClose: '---\ndraft: true\n---  \n# x',
  trailingTabOpen: '---\t\ndraft: true\n---\n# x',
  trailingTabClose: '---\ndraft: true\n---\t\n# x',
  crlf: '---\r\ndraft: true\r\n---\r\n# x',
  crOnly: '---\rdraft: true\r---\r# x',
  bomCrlfTrailing: '\uFEFF--- \r\ndraft: true\r\n--- \r\n# x',
  doubleBom: '\uFEFF\uFEFF---\ndraft: true\n---\n# x',
  empty: '---\n---\n# x',
  emptyBlankLine: '---\n\n---\n# x',
  emptyEof: '---\n---',
  eof: '---\ndraft: true\n---',
  innerBlankLines: '---\n\ndraft: true\n\n---\n# x',
  valueTrailingSpace: '---\ndraft: true   \n---\n# x',
  yamlDocumentEnd: '---\ndraft: true\n...\n# x',
  yamlDocumentEndTrailing: '---\ndraft: true\n...  \n# x',
  leadingNewline: '\n---\ndraft: true\n---\n# x',
  leadingSpace: ' ---\ndraft: true\n---\n# x',
  fourDashes: '----\ndraft: true\n----\n# x',
  textAfterOpen: '--- yaml\ndraft: true\n---\n# x',
  indentedClose: '---\ndraft: true\n ---\n# x',
  closeWithoutNewline: '---\ndraft: true\n---# x',
  nbspAfterOpen: '---\u00A0\ndraft: true\n---\n# x',
  unclosed: '---\ndraft: true\n# x',
  unclosedLaterRule: '---\na: 1\n# x\n\n---\nb\n',
  invalidCloseLaterRule: '---\na: 1\n---\t\n# x\n\n---\nb\n',
  blockScalarDashes: '---\na: |\n  ---x\n---\n# x',
  toml: '+++\ndraft = true\n+++\n# x',
  tomlBomTrailing: '\uFEFF+++ \ndraft = true\n+++ \n# x',
  tomlTabOpen: '+++\t\na = 1\n+++\n# x',
  tomlTabClose: '+++\na = 1\n+++\t\n# x',
  tomlDocumentEnd: '+++\ndraft = true\n...\n# x',
}

describe('mDX frontmatter', () => {
  it('parses YAML values into frontmatter and route configuration', async () => {
    const result = await parseMdxFrontmatter({
      kind: 'yaml',
      value: `info:
  title: Guide
matchFilters:
  slug: '/^[a-z-]+$/i'
  locale:
    - en
    - zh
inherit: false
draft: true
metadata:
  title: Guide | Moraine
  description: Guide description
  canonical: https://example.com/guide
  meta:
    - property: og:title
      content: Guide
  links:
    - rel: alternate
      href: /guide.md
tags:
  - docs`,
    })

    expect(result.data).toStrictEqual({
      info: { title: 'Guide' },
      matchFilters: { slug: '/^[a-z-]+$/i', locale: ['en', 'zh'] },
      inherit: false,
      draft: true,
      metadata: {
        title: 'Guide | Moraine',
        description: 'Guide description',
        canonical: 'https://example.com/guide',
        meta: [{ property: 'og:title', content: 'Guide' }],
        links: [{ rel: 'alternate', href: '/guide.md' }],
      },
      tags: ['docs'],
    })
    expect(result.routeConfig.info).toStrictEqual({ title: 'Guide' })
    expect(result.routeConfig.matchFilters).toMatchObject({
      slug: /^[a-z-]+$/i,
      locale: ['en', 'zh'],
    })
    expect(result.routeConfig.inherit).toBe(false)
    expect(result.routeConfig.draft).toBe(true)
    expect(result.routeConfig.metadata).toStrictEqual(result.data.metadata)
  })

  it('uses an empty object when frontmatter is absent or empty', async () => {
    await expect(parseMdxFrontmatter()).resolves.toMatchObject({
      data: {},
      routeConfig: {},
    })
    await expect(parseMdxFrontmatter({ kind: 'yaml', value: '' })).resolves.toMatchObject({
      data: {},
      routeConfig: {},
    })
  })

  it.each(Object.entries(FENCE_CASES))(
    'detects the %s frontmatter fence exactly like Satteri',
    async (_name, source) => {
      const { frontmatter } = await mdxToJs(source, { data: {} })
      expect(extractMdxFrontmatterBlock(source)).toStrictEqual(frontmatter ?? null)
    },
  )

  it.each([
    ['BOM-prefixed', '\uFEFF---\ndraft: true\ninfo:\n  title: Draft\n---\n\n# Draft\n'],
    ['trailing-space fenced', '--- \ndraft: true\ninfo:\n  title: Draft\n---  \n\n# Draft\n'],
  ])(
    'keeps route config of %s frontmatter identical between route-only and full compile',
    async (_name, source) => {
      const extracted = await extractMdxRouteData(source, '/tmp/draft.mdx')
      const compiled = await compileMdxRouteDocument(source, '/tmp/draft.mdx')
      expect(extracted.routeConfig.draft).toBe(true)
      expect(extracted.routeConfig).toStrictEqual(compiled.routeConfig)
      expect(extracted.frontmatter).toStrictEqual(compiled.frontmatter)
    },
  )

  it('rejects TOML and invalid YAML values', async () => {
    await expect(parseMdxFrontmatter({ kind: 'toml', value: 'title = "Guide"' })).rejects.toThrow(
      'TOML frontmatter is not supported',
    )
    await expect(parseMdxFrontmatter({ kind: 'yaml', value: '- one\n- two' })).rejects.toThrow(
      'must contain an object',
    )
    await expect(
      parseMdxFrontmatter({ kind: 'yaml', value: 'matchFilters:\n  slug: true' }),
    ).rejects.toThrow('frontmatter.matchFilters.slug')
  })
})

describe('serializeJavaScriptValue', () => {
  function evaluate(code: string): unknown {
    // oxlint-disable-next-line no-new-func -- evaluates generated module code in tests
    return new Function(`return (${code})`)()
  }

  it('round-trips supported values', () => {
    const value = {
      title: 'Guide',
      count: 3,
      negativeZero: -0,
      flags: [true, false, null],
      nested: { pattern: /^a+$/giu, date: new Date('2024-01-02T03:04:05.000Z') },
      skipped: undefined,
    }
    const result = evaluate(serializeJavaScriptValue(value)) as typeof value
    const { skipped: _skipped, ...expected } = value
    expect(result).toStrictEqual(expected)
    expect(Object.is(result.negativeZero, -0)).toBe(true)
    expect('skipped' in result).toBe(false)
  })

  it('keeps __proto__ keys as own properties instead of setting the prototype', async () => {
    const { data } = await parseMdxFrontmatter({
      kind: 'yaml',
      value: 'title: Guide\n__proto__:\n  polluted: true',
    })
    const result = evaluate(serializeJavaScriptValue(data)) as Record<string, unknown>
    expect(Object.getPrototypeOf(result)).toBe(Object.prototype)
    expect(Object.keys(result)).toStrictEqual(['title', '__proto__'])
    expect(Object.getOwnPropertyDescriptor(result, '__proto__')?.value).toStrictEqual({
      polluted: true,
    })
    expect((result as { polluted?: unknown }).polluted).toBeUndefined()
  })

  it.each([
    ['infinity', 'size: .inf', 'frontmatter.size: non-finite number Infinity'],
    ['negative infinity', 'size: -.inf', 'frontmatter.size: non-finite number -Infinity'],
    ['NaN', 'nested:\n  - .nan', 'frontmatter.nested[0]: non-finite number NaN'],
    [
      'binary',
      'blob: !!binary aGVsbG8=',
      /frontmatter\.blob: unsupported (?:Buffer|Uint8Array) value/,
    ],
    ['set', 'tags: !!set\n  ? a\n  ? b', 'frontmatter.tags: unsupported Set value'],
    ['ordered map', 'order: !!omap\n  - a: 1', 'frontmatter.order: unsupported Map value'],
  ] as Array<[string, string, string | RegExp]>)(
    'rejects %s values with a descriptive error',
    async (_name, yaml, message) => {
      const { data } = await parseMdxFrontmatter({ kind: 'yaml', value: yaml })
      expect(() => serializeJavaScriptValue(data, 'frontmatter')).toThrow(message)
    },
  )

  it('rejects functions, symbols and class instances', () => {
    expect(() => serializeJavaScriptValue({ fn: () => 1 }, 'route')).toThrow(
      'route.fn: unsupported function value',
    )
    expect(() => serializeJavaScriptValue({ 'a-b': Symbol('x') })).toThrow(
      '["a-b"]: unsupported symbol value',
    )
    expect(() => serializeJavaScriptValue({ value: new URL('https://x.dev') })).toThrow(
      'value: unsupported URL value',
    )
    expect(() => serializeJavaScriptValue(new Date(Number.NaN))).toThrow('invalid Date')
  })
})
