import type { AstNode } from './ast'

type WalkResult = void | 'skip' | 'stop' | AstNode[]
type Visitor = (node: AstNode, parent: AstNode | null) => WalkResult

export function walk(nodes: AstNode[], visit: Visitor, parent: AstNode | null = null): boolean {
  for (let index = 0; index < nodes.length; index++) {
    const node = nodes[index]
    const result = visit(node, parent)
    if (result === 'stop') {
      return false
    }
    if (Array.isArray(result)) {
      nodes.splice(index, 1, ...result)
      index += result.length - 1
      continue
    }
    if (result !== 'skip' && node.kind !== 'declaration' && node.nodes !== null) {
      if (!walk(node.nodes, visit, node)) {
        return false
      }
    }
  }
  return true
}
