import { parseSync } from 'vite'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { DEFAULT_EXTENSIONS, pickExports, toPickId, treeShake } from '../src/fs'

function langOf(path: string): 'jsx' | 'ts' | 'tsx' {
  if (path.endsWith('.tsx')) {
    return 'tsx'
  }
  return /\.[cm]?ts$/.test(path) ? 'ts' : 'jsx'
}

/** Picks exports and asserts the output is still a valid module. */
function pick(code: string, picks: Array<string>, id = 'page.tsx'): string {
  const result = pickExports(code, id, picks)
  const path = id.split('?')[0] ?? id
  const reparsed = parseSync(path, result.code, { lang: langOf(path), sourceType: 'module' })
  expect(reparsed.errors, result.code).toEqual([])
  return result.code
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('pickable extensions', () => {
  it('adds a lang query for every JS/TS module extension', () => {
    for (const ext of ['js', 'jsx', 'ts', 'tsx', 'mjs', 'cjs', 'mts', 'cts']) {
      expect(toPickId(`/r/a.${ext}`, ['route'])).toBe(`/r/a.${ext}?pick=route&lang.${ext}`)
    }
  })

  it('routes every pickable extension through the transform filter', async () => {
    const plugin = treeShake()
    const transform = plugin.transform as {
      filter: { id: RegExp }
      handler: (code: string, id: string) => { code: string } | undefined
    }
    for (const ext of ['js', 'jsx', 'ts', 'tsx', 'mjs', 'cjs', 'mts', 'cts']) {
      expect(transform.filter.id.test(toPickId(`/r/a.${ext}`, ['route']))).toBe(true)
    }
    const result = transform.handler(
      "import { db } from './db'\nexport const route = {}\nexport function GET() { return db }\n",
      toPickId('/r/a.mts', ['route']),
    )
    expect(result?.code).not.toContain('./db')
    expect(result?.code).toContain('export const route')
  })

  it('warns once for unpickable route extensions but not for markdown', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(toPickId('/r/a.md', ['default'])).toBe('/r/a.md?pick=default')
    expect(toPickId('/r/a.mdx', ['default'])).toBe('/r/a.mdx?pick=default')
    expect(warn).not.toHaveBeenCalled()
    expect(toPickId('/r/a.tsrx', ['route'])).toBe('/r/a.tsrx?pick=route')
    toPickId('/r/b.tsrx', ['default'])
    expect(warn).toHaveBeenCalledTimes(1)
    expect(String(warn.mock.calls[0]?.[0])).toContain('.tsrx')
  })

  it('does not scan unpickable extensions by default', () => {
    expect(DEFAULT_EXTENSIONS).not.toContain('tsrx')
  })
})

describe('destructured exports', () => {
  it('drops unpicked object destructuring and its imports', () => {
    const code = pick(
      "import { server } from './db'\nexport const { GET, POST } = server\nexport default function P() { return null }\n",
      ['default', '$css'],
    )
    expect(code).not.toContain('./db')
    expect(code).not.toContain('GET')
    expect(code).toContain('export default function P')
  })

  it('drops unpicked array destructuring and its imports', () => {
    const code = pick(
      "import { s } from './db'\nexport const [GET, POST = s.x] = s\nexport default function P() {}\n",
      ['default'],
    )
    expect(code).not.toContain('./db')
    expect(code).not.toContain('GET')
  })

  it('keeps a partially picked pattern exported whole', () => {
    const code = pick(
      "import { s } from './db'\nexport const { route, GET } = s\nexport default function P() {}\n",
      ['route'],
    )
    expect(code).toContain('export const { route, GET } = s')
    expect(code).toContain('./db')
    expect(code).not.toContain('function P')
  })

  it('keeps destructured locals still used by a picked export', () => {
    const code = pick(
      "import { s } from './db'\nexport const { GET } = s\nexport const route = { handler: GET }\n",
      ['route'],
    )
    expect(code).toContain('const { GET } = s')
    expect(code).not.toContain('export const { GET }')
    expect(code).toContain('./db')
  })
})

describe('typescript declarations', () => {
  it('removes overload signatures with their implementation', () => {
    const code = pick(
      "import { db } from 'db'\nexport function GET(a: string): void\nexport function GET(a: number): void\nexport function GET(a: any) { db(a) }\nexport default function P() {}\n",
      ['default'],
      'page.ts',
    )
    expect(code).not.toContain('GET')
    expect(code).not.toContain("'db'")
  })

  it('keeps picked overloads exported', () => {
    const code = pick(
      "import { db } from 'db'\nexport function GET(a: string): void\nexport function GET(a: any) { db(a) }\nexport default function P() {}\n",
      ['GET'],
      'page.ts',
    )
    expect(code).toContain('export function GET(a: string): void')
    expect(code).toContain('export function GET(a: any)')
    expect(code).toContain("'db'")
    expect(code).not.toContain('function P')
  })

  it('keeps ambient function declarations', () => {
    const code = pick(
      'declare function track(name: string): void\nexport const route = { preload: () => track("x") }\nexport default function P() {}\n',
      ['route'],
      'page.ts',
    )
    expect(code).toContain('declare function track')
  })

  it('does not treat interface members as value references', () => {
    const code = pick(
      "import { db, cfg } from 'db'\ninterface Props { db(x: string): void; cfg: string }\nexport const GET = () => db\nexport default function P(props: Props) { return null }\n",
      ['default'],
    )
    expect(code).not.toContain("'db'")
    expect(code).toContain('interface Props')
  })

  it('drops imports only referenced by types', () => {
    const code = pick(
      "import { db } from 'db'\nexport type GET = typeof db\nexport interface Row { value: typeof db }\nexport const route = 1\n",
      ['route'],
      'page.ts',
    )
    expect(code).not.toContain("'db'")
  })

  it('keeps enums and namespaces (documented retention)', () => {
    const code = pick(
      "import { db } from 'db'\nexport enum E { A = db.x }\nexport namespace N { export const x = db }\nexport default function P() {}\n",
      ['default'],
      'page.ts',
    )
    expect(code).toContain('export enum E')
    expect(code).toContain('export namespace N')
  })
})

describe('style imports', () => {
  it('drops side-effect imports of every CSS language unless $css is picked', () => {
    const langs = ['css', 'less', 'sass', 'scss', 'styl', 'stylus', 'pcss', 'postcss', 'sss']
    const source = `${langs.map((lang) => `import './a.${lang}'`).join('\n')}
import './b.module.css?inline'
export const route = {}
export default function P() { return null }
`
    const withoutCss = pick(source, ['route'])
    for (const lang of langs) {
      expect(withoutCss).not.toContain(`./a.${lang}`)
    }
    expect(withoutCss).not.toContain('./b.module.css?inline')

    const withCss = pick(source, ['default', '$css'])
    for (const lang of langs) {
      expect(withCss).toContain(`./a.${lang}`)
    }
  })

  it('drops unused CSS module bindings but keeps used ones', () => {
    const code = pick(
      "import styles from './a.module.scss'\nexport const route = {}\nexport default function P() { return styles.x }\n",
      ['route'],
    )
    expect(code).not.toContain('./a.module.scss')
    const kept = pick(
      "import styles from './a.module.scss'\nexport const route = {}\nexport default function P() { return styles.x }\n",
      ['default', '$css'],
    )
    expect(kept).toContain('./a.module.scss')
  })

  it('does not treat scripts named like styles as style imports', () => {
    const code = pick(
      "import './theme.css.ts'\nexport const route = {}\nexport default function P() {}\n",
      ['route'],
    )
    expect(code).toContain('./theme.css.ts')
  })
})

describe('export forms', () => {
  it('handles export lists, aliases and string names', () => {
    const code = pick(
      "const a = 1, b = 2\nconst c = 3\nexport { a as route, b as GET }\nexport { c as 'POST' }\n",
      ['route'],
    )
    expect(code).toContain('a as route')
    expect(code).not.toContain('GET')
    expect(code).not.toContain('POST')
    expect(code).not.toContain('b = 2')
  })

  it('handles re-exports', () => {
    const code = pick(
      "export { route } from './route'\nexport { GET } from './server'\nexport * as handlers from './handlers'\nexport * from './all'\n",
      ['route'],
    )
    expect(code).toContain("from './route'")
    expect(code).not.toContain('./server')
    expect(code).not.toContain('./handlers')
    // `export *` cannot be narrowed statically and is kept
    expect(code).toContain("export * from './all'")
  })

  it('handles default exports declared through a specifier', () => {
    const code = pick(
      "import z from 'z'\nfunction Page() { return helper() }\nfunction helper() {}\nexport { Page as default }\nexport const route = z\n",
      ['route'],
    )
    expect(code).not.toContain('Page')
    expect(code).not.toContain('helper')
    expect(code).toContain("import z from 'z'")
  })

  it('splits multi-declarator exports', () => {
    const picked = pick(
      "import a from 'a'\nimport b from 'b'\nexport const route = a, GET = b\nexport default function P() {}\n",
      ['route'],
    )
    expect(picked).toContain('export const route = a')
    expect(picked).not.toContain("'b'")

    const local = pick(
      "import a from 'a'\nexport const route = a, GET = 2, x = 3\nexport default function P() { return x }\n",
      ['default'],
    )
    expect(local).toContain('const x = 3')
    expect(local).not.toContain('export const x')
    expect(local).not.toContain("'a'")
    expect(local).not.toContain('GET')
  })
})

describe('scoping', () => {
  const cases: Array<[string, string]> = [
    [
      'parameter',
      "import { db } from 'db'\nexport const GET = () => db\nexport default function P(db) { return db }\n",
    ],
    [
      'catch clause',
      "import { e } from 'e'\nexport const GET = () => e\nexport default function P() { try {} catch (e) { return e } }\n",
    ],
    [
      'hoisted var',
      "import { v } from 'v'\nexport const GET = () => v\nexport default function P() { { var v = 1 } return v }\n",
    ],
    [
      'switch let',
      "import { a } from 'a'\nexport const GET = () => a\nexport default function P(k) { switch (k) { case 1: let a = 2; return a } }\n",
    ],
    [
      'nested function',
      "import { h } from 'h'\nexport const GET = () => h\nexport default function P() { function inner() { const h = 1; return h } return inner() }\n",
    ],
  ]
  for (const [name, source] of cases) {
    it(`drops imports shadowed by a ${name}`, () => {
      const code = pick(source, ['default'])
      expect(code).not.toMatch(/^import/m)
      expect(code).not.toContain('GET')
    })
  }

  it('keeps imports referenced through shorthand properties and JSX members', () => {
    const code = pick(
      "import x from 'x'\nimport ui from 'ui'\nexport const route = { x }\nexport default function P() { return <ui.Button /> }\n",
      ['route'],
    )
    expect(code).toContain("import x from 'x'")
    expect(code).not.toContain("'ui'")
  })
})

describe('rendering', () => {
  it('inserts a semicolon when removal would join statements', () => {
    const code = pick(
      'export const route = 1\nexport default function P() {}\n(globalThis as any).x = 1\n',
      ['route'],
    )
    const program = parseSync('page.tsx', code, { lang: 'tsx', sourceType: 'module' }).program
    expect(program.body).toHaveLength(2)
  })

  it('trims partially used imports', () => {
    expect(
      pick("import D, { a, b } from 'm'\nexport const route = D\nexport const GET = a + b\n", [
        'route',
      ]),
    ).toContain("import D from 'm'")
    expect(
      pick("import D, { a, b } from 'm'\nexport const route = a\nexport const GET = D + b\n", [
        'route',
      ]),
    ).toMatch(/import\s*\{\s*a\s*\}\s*from 'm'/)
    expect(
      pick("import D, * as ns from 'm'\nexport const route = ns\nexport const GET = D\n", [
        'route',
      ]),
    ).toMatch(/import\s+\* as ns from 'm'/)
  })

  it('handles CRLF line endings', () => {
    const code = pick(
      "import a from 'a'\r\nimport b from 'b'\r\nexport const route = a\r\nexport const GET = () => b\r\nexport default function P() { return 1 }\r\n",
      ['route'],
    )
    expect(code).toContain('export const route = a')
    expect(code).not.toContain("'b'")
    expect(code).not.toContain('GET')
  })

  it('removes decorated classes together with their decorators', () => {
    const code = pick(
      "import { dec } from 'd'\n@dec\nclass Service {}\nexport const GET = () => new Service()\nexport default function P() {}\n",
      ['default'],
      'page.ts',
    )
    expect(code).not.toContain('@dec')
    expect(code).not.toContain('Service')
    expect(code).not.toContain("'d'")
  })

  it('emits a source map pointing at the clean module path', () => {
    const result = pickExports(
      "import a from 'a'\nexport const route = a\nexport default function P() {}\n",
      '/abs/page.tsx?pick=route&lang.tsx',
      ['route'],
    )
    expect(result.map.sources).toEqual(['/abs/page.tsx'])
    expect(result.map.file).toBe('/abs/page.tsx')
    expect(result.map.sourcesContent?.[0]).toContain('export const route')
  })
})

describe('parse language', () => {
  it('parses .js modules as JavaScript, not TypeScript generics', () => {
    const code = pick(
      "import a from 'a'\nimport b from 'b'\nexport const route = a < b > (1)\nexport default function P() {}\n",
      ['route'],
      'page.js',
    )
    expect(code).toContain("import b from 'b'")
  })

  it('still accepts JSX in .js and .mjs modules', () => {
    for (const id of ['page.js', 'page.mjs', 'page.cjs']) {
      const code = pick(
        "import H from 'h'\nexport const route = {}\nexport default function P() { return <H /> }\n",
        ['default'],
        id,
      )
      expect(code).toContain('<H />')
    }
  })
})

describe('sweep performance', () => {
  it('removes a long chain of dead declarations in linear time', () => {
    const count = 2000
    let source = "import x from 'x'\nconst c0 = x\n"
    for (let index = 1; index <= count; index++) {
      source += `const c${index} = c${index - 1} + 1\n`
    }
    source += `export const route = {}\nexport default function P() { return c${count} }\n`
    const start = performance.now()
    const result = pickExports(source, 'page.tsx', ['route'])
    const elapsed = performance.now() - start
    expect(result.code.trim()).toBe('export const route = {}')
    expect(elapsed).toBeLessThan(500)
  })
})

describe('output validity invariant', () => {
  const corpus = [
    "import { heavy } from './heavy'\nimport './a.css'\nexport const route = { preload: () => heavy() }\nexport async function GET() { return heavy() }\nexport default function Page() { return <div>{heavy()}</div> }\n",
    "import H from 'h'\nfunction Page() { return Page.x + H }\nPage.x = 1\nexport const route = {}\nexport default Page\n",
    "import { o } from 'o'\nconst { a, ...rest } = o\nexport const route = () => rest\nexport default function P() { return a }\n",
    "import { list } from 'l'\nexport const route = {}\nfor (const x of list) console.log(x)\nexport default function P() {}\n",
    "import a from 'a'\nexport const route = {}\nconst h = a\n;[1].map((x) => x)\nexport default function P() { return h }\n",
    "import { db } from 'db'\nlet g\ng = function () { return db }\nexport const route = 1\nexport default function P() { return g() }\n",
    "const x = 1\nexport { x as 'route' }\nexport default class Page { static y = x }\n",
  ]
  const picks: Array<Array<string>> = [['route'], ['default', '$css'], ['GET'], []]
  it('re-parses every picked output', () => {
    let checked = 0
    for (const source of corpus) {
      for (const selection of picks) {
        pick(source, selection)
        checked++
      }
    }
    expect(checked).toBe(corpus.length * picks.length)
  })
})
