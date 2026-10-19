import { expandApply } from './apply'
import { cloneNodes, toCss, type AstNode } from './ast'
import { parseCss } from './css-parser'
import { DesignSystem } from './design-system'
import { compileCandidates } from './sort'
import { Theme } from './theme'
import { walk } from './walk'

export function compile(css: string): { build(candidates: string[]): string } {
  const ast = parseCss(css)
  const theme = new Theme()
  const custom = new Map<string, AstNode[]>()

  walk(ast, (node, parent) => {
    if (node.kind !== 'at-rule') {
      return
    }
    if (['@import', '@reference', '@source', '@variant', '@custom-variant'].includes(node.name)) {
      throw new Error(`Directive outside the mini compiler subset: ${node.name}`)
    }
    if (node.name === '@theme') {
      if (parent || !node.nodes || !['', 'inline'].includes(node.params)) {
        throw new Error('Use a top-level @theme or @theme inline block')
      }
      for (const child of node.nodes) {
        if (child.kind !== 'declaration' || !child.property.startsWith('--') || child.important) {
          throw new Error('@theme accepts custom property declarations only')
        }
        theme.add(child.property, child.value, node.params === 'inline')
      }
      return 'skip'
    }
    if (node.name === '@utility') {
      if (parent || !node.nodes?.length || !/^[a-z][\w-]*$/.test(node.params)) {
        throw new Error('Use a nonempty top-level static @utility')
      }
      if (custom.has(node.params)) {
        throw new Error(`Duplicate custom utility: ${node.params}`)
      }
      custom.set(node.params, node.nodes)
    }
    if (node.name === '@tailwind' && (node.params !== 'utilities' || node.nodes !== null)) {
      throw new Error('Only @tailwind utilities; is supported')
    }
  })

  const design = new DesignSystem(theme)
  for (const [name, body] of custom) {
    design.utilities.static.set(name, () => expandApply(body, design))
  }
  for (const name of custom.keys()) {
    design.compileCandidate(name)
  }
  let firstTheme = true
  let firstUtilities = true
  walk(ast, (node) => {
    if (node.kind !== 'at-rule') {
      return
    }
    if (node.name === '@theme') {
      const replacement = firstTheme && theme.toAst().nodes.length > 0 ? [theme.toAst()] : []
      firstTheme = false
      return replacement
    }
    if (node.name === '@utility') {
      return []
    }
    if (node.name === '@tailwind') {
      if (!firstUtilities) {
        return []
      }
      firstUtilities = false
    }
  })
  const prepared = expandApply(ast, design)
  const candidates = new Set<string>()
  let previous = ''
  let hasBuilt = false

  return {
    build(incoming) {
      let changed = !hasBuilt
      for (const candidate of incoming) {
        if (!candidates.has(candidate) && design.compileCandidate(candidate)) {
          candidates.add(candidate)
          changed = true
        }
      }
      if (!changed) {
        return previous
      }
      const output = cloneNodes(prepared)
      walk(output, (node) => {
        if (node.kind === 'at-rule' && node.name === '@tailwind') {
          return compileCandidates(candidates, design).map((candidate) => candidate.node)
        }
      })
      previous = toCss(output)
      hasBuilt = true
      return previous
    },
  }
}
