import { cloneNodes, type AstNode } from './ast'
import type { DesignSystem } from './design-system'
import { compileCandidates } from './sort'

export function expandApply(nodes: AstNode[], design: DesignSystem): AstNode[] {
  return nodes.flatMap((node): AstNode[] => {
    if (node.kind === 'at-rule' && node.name === '@apply') {
      if (node.nodes !== null || !node.params.trim()) {
        throw new Error('@apply requires candidates and no body')
      }
      const candidates = node.params.trim().split(/\s+/)
      for (const candidate of candidates) {
        if (!design.compileCandidate(candidate)) {
          throw new Error(`Cannot apply unknown utility: ${candidate}`)
        }
      }
      return compileCandidates(candidates, design)
        .flatMap((candidate) => cloneNodes(candidate.node.nodes))
    }
    if (node.kind === 'at-rule' && node.name === '@keyframes') {
      const hasApply = (children: AstNode[]): boolean => children.some((child) =>
        child.kind === 'at-rule' && child.name === '@apply'
        || child.kind !== 'declaration' && child.nodes !== null && hasApply(child.nodes))
      if (node.nodes && hasApply(node.nodes)) {
        throw new Error('@apply is not allowed inside @keyframes')
      }
    }
    if (node.kind !== 'declaration' && node.nodes !== null) {
      return [{ ...node, nodes: expandApply(node.nodes, design) }]
    }
    return [{ ...node }]
  })
}
