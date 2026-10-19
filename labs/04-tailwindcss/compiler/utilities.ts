import { decl, type AstNode } from './ast'
import type { Candidate, CandidateValue, UtilityNames } from './candidate'
import { Theme, spacingValue } from './theme'

type FunctionalCandidate = Extract<Candidate, { kind: 'functional' }>

export class Utilities {
  readonly static = new Map<string, () => AstNode[]>()
  readonly functional = new Map<string, (candidate: FunctionalCandidate) => AstNode[] | null>()

  names(): UtilityNames {
    return { static: new Set(this.static.keys()), functional: new Set(this.functional.keys()) }
  }
}

export function withAlpha(value: string, modifier: CandidateValue | null): string | null {
  if (!modifier) {
    return value
  }
  let alpha = modifier.value
  if (modifier.kind === 'named') {
    if (!/^\d+(?:\.\d+)?$/.test(alpha)) {
      return null
    }
    alpha += '%'
  } else if (/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(alpha)) {
    alpha = `${Number(alpha) * 100}%`
  }
  return alpha === '100%' ? value : `color-mix(in oklab, ${value} ${alpha}, transparent)`
}

export function createUtilities(theme: Theme): Utilities {
  const utilities = new Utilities()
  const staticRules: Record<string, [string, string]> = {
    block: ['display', 'block'],
    flex: ['display', 'flex'],
    grid: ['display', 'grid'],
    hidden: ['display', 'none'],
    relative: ['position', 'relative'],
    absolute: ['position', 'absolute'],
    underline: ['text-decoration-line', 'underline'],
    italic: ['font-style', 'italic'],
    'items-center': ['align-items', 'center'],
  }
  for (const [name, [property, value]] of Object.entries(staticRules)) {
    utilities.static.set(name, () => [decl(property, value)])
  }

  const spacingRules: Record<string, string> = {
    m: 'margin', mx: 'margin-inline', my: 'margin-block', mt: 'margin-top',
    p: 'padding', px: 'padding-inline', py: 'padding-block', pt: 'padding-top',
    gap: 'gap', w: 'width', h: 'height',
  }
  for (const [name, property] of Object.entries(spacingRules)) {
    utilities.functional.set(name, (candidate) => {
      const { value, modifier, negative } = candidate
      if (modifier || (negative && !name.startsWith('m'))) {
        return null
      }
      let resolved = value.kind === 'arbitrary'
        ? value.value
        : theme.resolve(value.value, [`--${name}`, '--spacing'])
      if (resolved === null && value.kind === 'named' && /^\d+(?:\.\d+)?$/.test(value.value)) {
        const multiplier = Number(value.value)
        if (Number.isFinite(multiplier) && multiplier * 4 % 1 === 0) {
          return [decl(property, spacingValue(theme, negative ? -multiplier : multiplier) ?? '')]
            .filter((node) => node.value !== '')
        }
      }
      if (resolved === null) {
        return null
      }
      if (negative) {
        resolved = `calc(${resolved} * -1)`
      }
      return [decl(property, resolved)]
    })
  }

  for (const [name, property] of [['bg', 'background-color'], ['text', 'color']]) {
    utilities.functional.set(name, (candidate) => {
      if (candidate.negative) {
        return null
      }
      const value = candidate.value.kind === 'arbitrary'
        ? candidate.value.value
        : theme.resolve(candidate.value.value, ['--color'])
      if (value === null) {
        return null
      }
      const color = withAlpha(value, candidate.modifier)
      return color === null ? null : [decl(property, color)]
    })
  }
  return utilities
}
