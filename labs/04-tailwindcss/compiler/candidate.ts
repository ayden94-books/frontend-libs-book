import { decodeArbitrary, isValidValue, segment } from './segment'

export type CandidateValue = { kind: 'named' | 'arbitrary'; value: string }
type Common = { raw: string; variants: string[]; important: boolean; negative: boolean }
export type Candidate =
  | (Common & { kind: 'static'; root: string })
  | (Common & {
      kind: 'functional'
      root: string
      value: CandidateValue
      modifier: CandidateValue | null
    })
  | (Common & {
      kind: 'arbitrary'
      property: string
      value: string
      modifier: CandidateValue | null
    })

export type UtilityNames = { static: Set<string>; functional: Set<string> }

function parseValue(raw: string): CandidateValue | null {
  if (raw.startsWith('[') && raw.endsWith(']')) {
    const value = decodeArbitrary(raw.slice(1, -1))
    return isValidValue(value) ? { kind: 'arbitrary', value } : null
  }
  return /^[\w.%-]+$/.test(raw) ? { kind: 'named', value: raw } : null
}

export function parseCandidate(raw: string, names: UtilityNames): Candidate | null {
  if (!raw || /\s/.test(raw)) {
    return null
  }
  const parts = segment(raw, ':')
  if (!parts || parts.some((part) => part === '')) {
    return null
  }
  let base = parts.pop() ?? ''
  const variants = parts.reverse()
  const important = base.startsWith('!') || base.endsWith('!')
  if (base.endsWith('!')) {
    base = base.slice(0, -1)
  } else if (base.startsWith('!')) {
    base = base.slice(1)
  }
  const negative = base.startsWith('-')
  if (negative) {
    base = base.slice(1)
  }
  const common = { raw, variants, important, negative }
  if (names.static.has(base) && !negative) {
    return { ...common, kind: 'static', root: base }
  }
  const pieces = segment(base, '/')
  if (!pieces || pieces.length > 2) {
    return null
  }
  const [utility, modifierRaw] = pieces
  const modifier = modifierRaw === undefined ? null : parseValue(modifierRaw)
  if (modifierRaw !== undefined && !modifier) {
    return null
  }
  if (utility.startsWith('[') && utility.endsWith(']') && !negative) {
    const inner = utility.slice(1, -1)
    const colon = inner.indexOf(':')
    const property = inner.slice(0, colon)
    const value = decodeArbitrary(inner.slice(colon + 1))
    if (colon < 1 || !/^--[\w-]+$|^-?[a-z][\w-]*$/.test(property) || !isValidValue(value)) {
      return null
    }
    return { ...common, kind: 'arbitrary', property, value, modifier }
  }
  const roots = [...names.functional].sort((a, b) => b.length - a.length)
  for (const root of roots) {
    if (!utility.startsWith(`${root}-`)) {
      continue
    }
    const value = parseValue(utility.slice(root.length + 1))
    if (value) {
      return { ...common, kind: 'functional', root, value, modifier }
    }
  }
  return null
}
