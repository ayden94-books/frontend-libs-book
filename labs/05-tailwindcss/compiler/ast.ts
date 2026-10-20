export type Declaration = {
  kind: 'declaration'
  property: string
  value: string
  important: boolean
}

export type StyleRule = { kind: 'rule'; selector: string; nodes: AstNode[] }
export type AtRule = {
  kind: 'at-rule'
  name: string
  params: string
  nodes: AstNode[] | null
}
export type AstNode = Declaration | StyleRule | AtRule

export function decl(property: string, value: string, important = false): Declaration {
  return { kind: 'declaration', property, value, important }
}

export function rule(selector: string, nodes: AstNode[]): StyleRule {
  return { kind: 'rule', selector, nodes }
}

export function atRule(name: string, params: string, nodes: AstNode[] | null): AtRule {
  return { kind: 'at-rule', name, params, nodes }
}

export function cloneNodes(nodes: AstNode[]): AstNode[] {
  return nodes.map((node) => {
    if (node.kind === 'declaration') {
      return { ...node }
    }
    if (node.kind === 'rule') {
      return { ...node, nodes: cloneNodes(node.nodes) }
    }
    return { ...node, nodes: node.nodes === null ? null : cloneNodes(node.nodes) }
  })
}

export function toCss(nodes: AstNode[], depth = 0): string {
  const indent = '  '.repeat(depth)
  return nodes.map((node) => {
    if (node.kind === 'declaration') {
      return `${indent}${node.property}: ${node.value}${node.important ? ' !important' : ''};\n`
    }
    const head = node.kind === 'rule'
      ? node.selector
      : `${node.name}${node.params ? ` ${node.params}` : ''}`
    if (node.nodes === null) {
      return `${indent}${head};\n`
    }
    return `${indent}${head} {\n${toCss(node.nodes, depth + 1)}${indent}}\n`
  }).join('')
}
