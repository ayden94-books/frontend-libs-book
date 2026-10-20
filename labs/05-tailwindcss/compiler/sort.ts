import type { AstNode } from './ast'
import type { CompiledCandidate, DesignSystem } from './design-system'
import { compareVariants, type Variant } from './variants'
import { walk } from './walk'

const PROPERTY_ORDER = [
  'position', 'margin', 'margin-inline', 'margin-block', 'margin-top',
  'display', 'height', 'width', 'align-items', 'gap', 'background-color',
  'padding', 'padding-inline', 'padding-block', 'padding-top', 'color',
  'font-style', 'text-decoration-line',
]

function propertyOrder(nodes: AstNode[]): { order: number[]; count: number } {
  const order = new Set<number>()
  let count = 0
  walk(nodes, (node) => {
    if (node.kind === 'declaration') {
      count++
      const index = PROPERTY_ORDER.indexOf(node.property)
      if (index >= 0) {
        order.add(index)
      }
    }
  })
  return { order: [...order].sort((a, b) => a - b), count }
}

export function compileCandidates(rawCandidates: Iterable<string>, design: DesignSystem): CompiledCandidate[] {
  const compiled: CompiledCandidate[] = []
  for (const raw of new Set(rawCandidates)) {
    const candidate = design.compileCandidate(raw)
    if (candidate) {
      compiled.push(candidate)
    }
  }
  const variants = compiled.flatMap((candidate) => candidate.variants).sort(compareVariants)
  const ordered: Variant[] = []
  for (const variant of variants) {
    if (ordered.length === 0 || compareVariants(ordered[ordered.length - 1], variant) !== 0) {
      ordered.push(variant)
    }
  }
  const sorting = new Map(compiled.map((candidate) => {
    let mask = 0n
    for (const variant of candidate.variants) {
      mask |= 1n << BigInt(ordered.findIndex((entry) => compareVariants(entry, variant) === 0))
    }
    return [candidate, { mask, properties: propertyOrder(candidate.node.nodes) }] as const
  }))
  return compiled.sort((a, b) => {
    const left = sorting.get(a)
    const right = sorting.get(b)
    if (!left || !right) {
      throw new Error('Missing compiler sort metadata')
    }
    if (left.mask !== right.mask) {
      return left.mask < right.mask ? -1 : 1
    }
    const length = Math.max(left.properties.order.length, right.properties.order.length)
    for (let index = 0; index < length; index++) {
      const l = left.properties.order[index] ?? Infinity
      const r = right.properties.order[index] ?? Infinity
      if (l !== r) {
        return l < r ? -1 : 1
      }
    }
    return right.properties.count - left.properties.count
      || (a.raw === b.raw ? 0 : a.raw < b.raw ? -1 : 1)
  })
}
