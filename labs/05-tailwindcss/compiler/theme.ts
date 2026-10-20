import { decl, rule, type StyleRule } from './ast'

export class Theme {
  private values = new Map<string, { value: string; inline: boolean }>()

  add(key: string, value: string, inline = false): void {
    if (!key.startsWith('--')) {
      throw new Error(`Theme key must be a custom property: ${key}`)
    }
    if (key.endsWith('*')) {
      if (value !== 'initial') {
        throw new Error('A theme namespace reset requires initial')
      }
      const prefix = key.slice(0, -1)
      for (const existing of this.values.keys()) {
        if (existing.startsWith(prefix)) {
          this.values.delete(existing)
        }
      }
      return
    }
    if (value === 'initial') {
      this.values.delete(key)
      return
    }
    this.values.set(key, { value, inline })
  }

  resolve(value: string | null, namespaces: string[], forceInline = false): string | null {
    for (const namespace of namespaces) {
      const key = value === null ? namespace : `${namespace}-${value}`
      const entry = this.values.get(key)
      if (entry) {
        return forceInline || entry.inline ? entry.value : `var(${key})`
      }
    }
    return null
  }

  keys(namespace: string): string[] {
    return [...this.values.keys()]
      .filter((key) => key.startsWith(`${namespace}-`))
      .map((key) => key.slice(namespace.length + 1))
  }

  toAst(): StyleRule {
    return rule(':root, :host', [...this.values]
      .filter(([, entry]) => !entry.inline)
      .map(([key, entry]) => decl(key, entry.value)))
  }
}

export function spacingValue(theme: Theme, multiplier: number): string | null {
  const spacing = theme.resolve(null, ['--spacing'])
  if (spacing === null) {
    return null
  }
  if (multiplier === 0) {
    return '0px'
  }
  if (multiplier === 1) {
    return spacing
  }
  return `calc(${spacing} * ${multiplier})`
}
