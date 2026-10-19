import { atRule, rule, type AstNode } from './ast'
import { decodeArbitrary, isValidValue } from './segment'
import type { Theme } from './theme'

export type Variant =
  | { kind: 'static'; root: 'hover' | 'focus' | 'disabled' }
  | { kind: 'functional'; root: 'min'; value: string }
  | { kind: 'compound'; root: 'group'; variant: Extract<Variant, { kind: 'static' }> }
  | { kind: 'arbitrary'; selector: string }

export function parseVariant(raw: string, theme: Theme): Variant | null {
  if (raw === 'hover' || raw === 'focus' || raw === 'disabled') {
    return { kind: 'static', root: raw }
  }
  if (raw.startsWith('group-')) {
    const child = parseVariant(raw.slice(6), theme)
    return child?.kind === 'static' ? { kind: 'compound', root: 'group', variant: child } : null
  }
  const breakpoint = raw.startsWith('min-[') && raw.endsWith(']')
    ? raw.slice(5, -1)
    : theme.resolve(raw.startsWith('min-') ? raw.slice(4) : raw, ['--breakpoint'], true)
  if (breakpoint && /^\d+(?:\.\d+)?(?:px|rem|em)$/.test(breakpoint)) {
    return { kind: 'functional', root: 'min', value: breakpoint }
  }
  if (raw.startsWith('[') && raw.endsWith(']')) {
    const selector = decodeArbitrary(raw.slice(1, -1))
    if (selector.includes('&') && isValidValue(selector) && !selector.startsWith('@')) {
      return { kind: 'arbitrary', selector }
    }
  }
  return null
}

export function applyVariant(nodes: AstNode[], variant: Variant): AstNode[] {
  if (variant.kind === 'functional') {
    return [atRule('@media', `(width >= ${variant.value})`, nodes)]
  }
  if (variant.kind === 'arbitrary') {
    return [rule(variant.selector, nodes)]
  }
  const root = variant.kind === 'compound' ? variant.variant.root : variant.root
  const selector = variant.kind === 'compound'
    ? `&:is(:where(.group):${root} *)`
    : `&:${root}`
  return [rule(selector, root === 'hover'
    ? [atRule('@media', '(hover: hover)', nodes)]
    : nodes)]
}

export function compareVariants(a: Variant, b: Variant): number {
  const order = (variant: Variant) => {
    if (variant.kind === 'compound') {
      return 0
    }
    if (variant.kind === 'static') {
      return 1
    }
    return variant.kind === 'functional' ? 2 : 3
  }
  const group = order(a) - order(b)
  if (group !== 0) {
    return group
  }
  if (a.kind === 'functional' && b.kind === 'functional') {
    const unitA = a.value.replace(/[\d.]/g, '')
    const unitB = b.value.replace(/[\d.]/g, '')
    if (unitA !== unitB) {
      return unitA < unitB ? -1 : 1
    }
    return parseFloat(a.value) - parseFloat(b.value)
  }
  if (a.kind === 'compound' && b.kind === 'compound') {
    return compareVariants(a.variant, b.variant)
  }
  if (a.kind === 'static' && b.kind === 'static') {
    return ['hover', 'focus', 'disabled'].indexOf(a.root)
      - ['hover', 'focus', 'disabled'].indexOf(b.root)
  }
  if (a.kind === 'arbitrary' && b.kind === 'arbitrary') {
    return a.selector === b.selector ? 0 : a.selector < b.selector ? -1 : 1
  }
  return 0
}
