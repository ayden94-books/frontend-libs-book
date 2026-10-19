export function scanCandidates(source: string): string[] {
  const candidates = new Set<string>()
  const boundary = /[\s"'`<>=,;{}()]/

  for (let start = 0; start < source.length; start++) {
    if (!/[a-zA-Z_!@[\]-]/.test(source[start])) {
      continue
    }
    if (start > 0 && !boundary.test(source[start - 1]) && source[start - 1] !== '[') {
      continue
    }
    let end = start
    let quote = ''
    const brackets: string[] = []
    while (end < source.length) {
      const char = source[end]
      if (char === '\\') {
        end += 2
        continue
      }
      if (quote) {
        if (char === quote) {
          quote = ''
        }
      } else if (brackets.length > 0 && (char === "'" || char === '"')) {
        quote = char
      } else if (char === '[' || char === '(') {
        brackets.push(char === '[' ? ']' : ')')
      } else if (char === ']' || char === ')') {
        if (brackets.pop() !== char) {
          break
        }
      } else if (/\s/.test(char) || (brackets.length === 0 && boundary.test(char))) {
        break
      }
      end++
    }
    const raw = source.slice(start, end).replace(/:$/, '')
    if (raw && !quote && brackets.length === 0 && !raw.includes('${')) {
      candidates.add(raw)
    }
  }
  return [...candidates].sort()
}
