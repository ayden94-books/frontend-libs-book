import { compile as compileTailwind, Polyfills } from 'tailwindcss'
import { describe, expect, it } from 'vitest'
import { decl, rule, toCss, type AstNode } from './ast'
import { parseCandidate } from './candidate'
import { compile } from './compile'
import { parseCss } from './css-parser'
import { DesignSystem } from './design-system'
import { scanCandidates } from './scanner'
import { segment } from './segment'
import { compileCandidates } from './sort'
import { Theme } from './theme'
import { applyVariant, parseVariant } from './variants'
import { walk } from './walk'

const INPUT = `
@theme {
  --color-red-500: #ef4444;
  --color-blue-500: #3b82f6;
  --spacing: 0.25rem;
  --spacing-big: 100rem;
  --breakpoint-md: 48rem;
}
@tailwind utilities;
`

function createDesign(): DesignSystem {
  const theme = new Theme()
  theme.add('--spacing', '0.25rem')
  theme.add('--color-red-500', '#ef4444')
  theme.add('--breakpoint-md', '48rem')
  return new DesignSystem(theme)
}

function declarations(css: string): string[] {
  const output: string[] = []
  walk(parseCss(css), (node) => {
    if (node.kind === 'rule' && node.selector === ':root, :host') {
      return 'skip'
    }
    if (node.kind === 'declaration') {
      output.push(`${node.property}:${node.value}${node.important ? '!important' : ''}`)
    }
  })
  return output.sort()
}

describe('CSS AST', () => {
  it('parseCss: nested strings and functions -> preserves structural delimiters', () => {
    const css = `.card { content: "a;}:b"; width: calc(100% - 2rem); &:hover { color: red } }`

    const ast = parseCss(css)

    expect(parseCss(toCss(ast))).toEqual(ast)
    expect(declarations(toCss(ast))).toContain('content:"a;}:b"')
  })

  it('parseCss: comments and important -> produces declarations without comment text', () => {
    const css = '/* comment */ .card { color: red !important; /* end */ }'

    const ast = parseCss(css)

    expect(ast).toEqual([rule('.card', [decl('color', 'red', true)])])
  })

  it('parseCss: empty block and statement -> preserves distinct at-rule forms', () => {
    const css = '@layer base; @media print {}'

    const output = toCss(parseCss(css))

    expect(output).toBe('@layer base;\n@media print {\n}\n')
  })

  it.each(['.a {', '.a { color: "red; }', '}', '/* no end', '.a { width: calc(2px; }'])(
    'parseCss: malformed input %s -> throws a syntax error',
    (css) => {
      expect(() => parseCss(css)).toThrow()
    },
  )

  it('walk: replacement and skip -> does not revisit inserted children', () => {
    const ast: AstNode[] = [rule('.a', [decl('color', 'red')]), decl('width', '1px')]
    const visited: string[] = []

    walk(ast, (node) => {
      visited.push(node.kind)
      if (node.kind === 'rule') {
        return [rule('.b', [decl('color', 'blue')])]
      }
    })

    expect(visited).toEqual(['rule', 'declaration'])
    expect(toCss(ast)).toContain('.b')
  })

  it('walk: stop inside a nested rule -> does not visit later siblings', () => {
    const ast = [rule('.a', [decl('color', 'red')]), rule('.b', [])]
    const visited: string[] = []

    const completed = walk(ast, (node) => {
      if (node.kind === 'declaration') {
        return 'stop'
      }
      visited.push(node.kind === 'rule' ? node.selector : node.name)
    })

    expect(completed).toBe(false)
    expect(visited).toEqual(['.a'])
  })
})

describe('Scanning and candidates', () => {
  it('scanCandidates: HTML and JS literals -> extracts complete classes without executing code', () => {
    const source = `<div class="flex hover:md:bg-red-500/50 w-[calc(100%-2rem)]"></div>
      const classes = ['p-4', 'p-4', '[content:"hello_world"]']`

    const found = scanCandidates(source)

    expect(found).toEqual(expect.arrayContaining([
      'flex', 'hover:md:bg-red-500/50', 'w-[calc(100%-2rem)]', 'p-4', '[content:"hello_world"]',
    ]))
    expect(found.filter((candidate) => candidate === 'p-4')).toHaveLength(1)
  })

  it('scanCandidates: dynamic interpolation -> never synthesizes a class name', () => {
    const source = 'const color = "red"; const className = `bg-${color}-500`'

    const output = compile(INPUT).build(scanCandidates(source))

    expect(output).not.toContain('.bg-red-500')
  })

  it('segment: delimiters within brackets -> splits only outer variants', () => {
    const input = 'hover:[&:nth-child(2)]:[color:rgb(1,2,3)]'

    const parts = segment(input, ':')

    expect(parts).toEqual(['hover', '[&:nth-child(2)]', '[color:rgb(1,2,3)]'])
  })

  it('parseCandidate: stacked variants and modifier -> stores reverse application order', () => {
    const design = createDesign()

    const candidate = parseCandidate('hover:md:bg-red-500/50!', design.utilities.names())

    expect(candidate).toMatchObject({
      kind: 'functional', root: 'bg', variants: ['md', 'hover'],
      important: true, negative: false,
      value: { kind: 'named', value: 'red-500' },
      modifier: { kind: 'named', value: '50' },
    })
  })

  it('parseCandidate: negative arbitrary margin -> separates sign and value', () => {
    const design = createDesign()

    const candidate = parseCandidate('-m-[2rem]', design.utilities.names())

    expect(candidate).toMatchObject({
      kind: 'functional', root: 'm', negative: true,
      value: { kind: 'arbitrary', value: '2rem' },
    })
  })

  it.each(['bg-red-500/50/20', 'p-[]', 'hover::flex', '[color:red;display:none]', '!flex!'])(
    'parseCandidate: invalid syntax %s -> returns null',
    (raw) => {
      const design = createDesign()

      const candidate = parseCandidate(raw, design.utilities.names())

      expect(candidate).toBeNull()
    },
  )

  it('compile: unrelated extracted words -> silently rejects unknown utilities', () => {
    const source = 'const className = "flex"; unrelated prose'

    const output = declarations(compile(INPUT).build(scanCandidates(source)))

    expect(output).toEqual(['display:flex'])
  })
})

describe('Theme utilities and variants', () => {
  it('Theme.resolve: namespaces and inline -> distinguishes references from raw values', () => {
    const theme = new Theme()
    theme.add('--color-brand', 'red')
    theme.add('--spacing', '0.25rem', true)

    const values = [
      theme.resolve('brand', ['--color']),
      theme.resolve(null, ['--spacing']),
      theme.resolve('missing', ['--color']),
      theme.keys('--color'),
    ]

    expect(values).toEqual(['var(--color-brand)', '0.25rem', null, ['brand']])
  })

  it('compile: theme namespace reset -> invalidates removed color names', () => {
    const css = '@theme { --color-red: red; --color-*: initial; --color-blue: blue; } @tailwind utilities;'

    const output = declarations(compile(css).build(['bg-red', 'bg-blue']))

    expect(output).toEqual(['background-color:var(--color-blue)'])
  })

  it.each(['p-0', 'p-1', 'p-4', 'px-2.5', 'p-big', '-m-4', 'w-[23px]'])(
    'compile: supported spacing %s -> generates a declaration',
    (raw) => {
      const compiler = compile(INPUT)

      const output = declarations(compiler.build([raw]))

      expect(output).toHaveLength(1)
    },
  )

  it.each(['-p-4', 'p-4/50', 'p-0.3', 'bg-missing', 'unknown:flex', 'group-md:flex'])(
    'compile: unsupported semantic candidate %s -> emits no utility',
    (raw) => {
      const compiler = compile(INPUT)

      const output = declarations(compiler.build([raw]))

      expect(output).toEqual([])
    },
  )

  it('applyVariant: hover -> preserves hover media guard', () => {
    const nodes = [decl('display', 'flex')]

    const output = applyVariant(nodes, { kind: 'static', root: 'hover' })

    expect(toCss(output)).toBe('&:hover {\n  @media (hover: hover) {\n    display: flex;\n  }\n}\n')
  })

  it('parseVariant: group hover -> represents a variant containing another variant', () => {
    const theme = new Theme()

    const variant = parseVariant('group-hover', theme)

    expect(variant).toEqual({ kind: 'compound', root: 'group', variant: { kind: 'static', root: 'hover' } })
  })

  it('compile: variant stacking -> wraps the rightmost variant first', () => {
    const compiler = compile(INPUT)

    const output = compiler.build(['hover:md:flex'])

    expect(output).toContain('&:hover {\n    @media (hover: hover) {\n      @media (width >= 48rem)')
  })

  it.each([
    ['min-[50rem]:flex', '@media (width >= 50rem)'],
    ['[&_p]:flex', '& p {'],
    ['group-focus:flex', '&:is(:where(.group):focus *)'],
  ])('compile: supported variant %s -> emits the expected condition', (raw, condition) => {
    const compiler = compile(INPUT)

    const output = compiler.build([raw])

    expect(output).toContain(condition)
    expect(declarations(output)).toEqual(['display:flex'])
  })
})

describe('Compilation and directives', () => {
  it('compileCandidates: reversed input -> preserves deterministic property and variant order', () => {
    const classes = ['hover:p-4', 'px-4', 'p-4', 'bg-red-500', 'flex', 'md:flex']

    const first = compileCandidates(classes, createDesign()).map((candidate) => candidate.raw)
    const second = compileCandidates(classes.toReversed(), createDesign()).map((candidate) => candidate.raw)

    expect(first).toEqual(second)
    expect(first).toEqual(['flex', 'bg-red-500', 'p-4', 'px-4', 'hover:p-4', 'md:flex'])
  })

  it('DesignSystem.compileCandidate: repeated valid and invalid input -> reuses success and remembers failure', () => {
    const design = createDesign()
    const first = design.compileCandidate('flex')

    const second = design.compileCandidate('flex')
    design.compileCandidate('no-such-class')

    expect(second).toBe(first)
    expect(design.invalidCandidates.has('no-such-class')).toBe(true)
  })

  it('build: later candidates and empty input -> accumulates instead of deleting previous classes', () => {
    const compiler = compile(INPUT)
    compiler.build(['flex'])

    const expanded = compiler.build(['p-4'])
    const unchanged = compiler.build([])

    expect(unchanged).toBe(expanded)
    expect(declarations(unchanged)).toEqual(['display:flex', 'padding:calc(var(--spacing) * 4)'])
  })

  it('compile: apply references a later utility -> resolves definitions before substitution', () => {
    const css = `${INPUT} .button { @apply badge; } @utility badge { @apply flex p-4; color: red; }`

    const output = compile(css).build([])

    expect(output).toContain('.button')
    expect(output).not.toContain('@apply')
    expect(output).not.toContain('@utility')
    expect(declarations(output)).toEqual(['color:red', 'display:flex', 'padding:calc(var(--spacing) * 4)'])
  })

  it('compile: nested apply and important sibling -> keeps cached utility declarations isolated', () => {
    const css = `${INPUT} @utility badge { @apply flex; &:focus { @apply p-4; } }`

    const output = compile(css).build(['badge!', 'badge'])

    expect(declarations(output)).toEqual([
      'display:flex', 'display:flex!important',
      'padding:calc(var(--spacing) * 4)', 'padding:calc(var(--spacing) * 4)!important',
    ])
  })

  it.each([
    '.button { @apply absent; }',
    '@utility a { @apply b; } @utility b { @apply a; }',
    '@keyframes turn { to { @apply flex; } }',
    '@utility badge {}',
    '.button { @utility badge { display: flex; } }',
    '@source "../components";',
  ])('compile: invalid explicit directive %s -> raises an error', (css) => {
    expect(() => compile(css)).toThrow()
  })

  it('compile: no utilities insertion point -> still expands explicit apply', () => {
    const css = '.button { @apply flex; }'

    const output = compile(css).build(['grid'])

    expect(declarations(output)).toEqual(['display:flex'])
  })

  it('compile: repeated utility insertion points -> inserts generated rules once', () => {
    const css = '@tailwind utilities; @tailwind utilities;'

    const output = declarations(compile(css).build(['flex']))

    expect(output).toEqual(['display:flex'])
  })
})

describe('Real Tailwind CSS 4.3.3 comparison', () => {
  it.each([
    'flex', 'underline', 'bg-red-500', 'bg-red-500/50', 'bg-[#123456]',
    'p-0', 'p-1', 'p-4', 'px-2.5', '-m-4', 'w-[23px]',
    '[color:red]', 'flex!', 'hover:flex', 'md:flex', 'group-hover:flex',
  ])('compile: identical %s candidate -> matches normalized declarations in real Tailwind', async (raw) => {
    const real = await compileTailwind(INPUT, { polyfills: Polyfills.None })
    const mini = compile(INPUT)

    const actual = declarations(mini.build([raw]))
    const expected = declarations(real.build([raw]))

    expect(expected.length).toBeGreaterThan(0)
    expect(actual).toEqual(expected)
  })

  it('compile: same apply and utility input -> matches real expanded declarations', async () => {
    const css = `${INPUT} @utility badge { @apply flex p-4; } .button { @apply badge; }`
    const real = await compileTailwind(css)
    const mini = compile(css)

    const actual = declarations(mini.build([]))

    expect(actual).toEqual(declarations(real.build([])))
  })

  it('real compile: default color compatibility -> adds a fallback outside the mini subset', async () => {
    const real = await compileTailwind(INPUT)

    const output = declarations(real.build(['bg-red-500/50']))

    expect(output).toEqual([
      'background-color:color-mix(in oklab, var(--color-red-500) 50%, transparent)',
      'background-color:color-mix(in srgb, #ef4444 50%, transparent)',
    ])
  })
})
