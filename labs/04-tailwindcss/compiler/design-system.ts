import { cloneNodes, decl, rule, type AstNode, type StyleRule } from './ast'
import { parseCandidate } from './candidate'
import type { Theme } from './theme'
import { createUtilities, withAlpha } from './utilities'
import { applyVariant, parseVariant, type Variant } from './variants'
import { walk } from './walk'

export type CompiledCandidate = { raw: string; node: StyleRule; variants: Variant[] }

export function escapeClass(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, (char) => `\\${char}`)
}

export class DesignSystem {
  readonly utilities
  readonly invalidCandidates = new Set<string>()
  private cache = new Map<string, CompiledCandidate>()
  private active = new Set<string>()

  constructor(readonly theme: Theme) {
    this.utilities = createUtilities(theme)
  }

  compileCandidate(raw: string): CompiledCandidate | null {
    const cached = this.cache.get(raw)
    if (cached) {
      return cached
    }
    if (this.invalidCandidates.has(raw)) {
      return null
    }
    if (this.active.has(raw)) {
      throw new Error(`Circular @apply dependency: ${[...this.active, raw].join(' -> ')}`)
    }
    const candidate = parseCandidate(raw, this.utilities.names())
    if (!candidate) {
      this.invalidCandidates.add(raw)
      return null
    }
    const variants: Variant[] = []
    for (const variantRaw of candidate.variants) {
      const variant = parseVariant(variantRaw, this.theme)
      if (!variant) {
        this.invalidCandidates.add(raw)
        return null
      }
      variants.push(variant)
    }
    this.active.add(raw)
    let nodes: AstNode[] | null
    try {
      if (candidate.kind === 'arbitrary') {
        const value = withAlpha(candidate.value, candidate.modifier)
        nodes = value === null ? null : [decl(candidate.property, value)]
      } else if (candidate.kind === 'static') {
        nodes = this.utilities.static.get(candidate.root)?.() ?? null
      } else {
        nodes = this.utilities.functional.get(candidate.root)?.(candidate) ?? null
      }
    } finally {
      this.active.delete(raw)
    }
    if (!nodes || nodes.length === 0) {
      this.invalidCandidates.add(raw)
      return null
    }
    nodes = cloneNodes(nodes)
    if (candidate.important) {
      walk(nodes, (node) => {
        if (node.kind === 'declaration') {
          node.important = true
        }
      })
    }
    for (const variant of variants) {
      nodes = applyVariant(nodes, variant)
    }
    const result = { raw, node: rule(`.${escapeClass(raw)}`, nodes), variants }
    this.cache.set(raw, result)
    return result
  }
}
