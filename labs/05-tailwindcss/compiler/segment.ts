export function segment(input: string, separator: string): string[] | null {
  const result: string[] = []
  const stack: string[] = []
  let quote = ''
  let start = 0
  for (let index = 0; index < input.length; index++) {
    const char = input[index]
    if (char === '\\') {
      index++
      continue
    }
    if (quote) {
      if (char === quote) {
        quote = ''
      }
      continue
    }
    if (char === '"' || char === "'") {
      quote = char
      continue
    }
    if (char === '(' || char === '[' || char === '{') {
      stack.push(char === '(' ? ')' : char === '[' ? ']' : '}')
    } else if (char === ')' || char === ']' || char === '}') {
      if (stack.pop() !== char) {
        return null
      }
    } else if (char === separator && stack.length === 0) {
      result.push(input.slice(start, index))
      start = index + 1
    }
  }
  if (quote || stack.length > 0 || input.endsWith('\\')) {
    return null
  }
  result.push(input.slice(start))
  return result
}

export function decodeArbitrary(input: string): string {
  return input.replace(/\\_|_/g, (match) => match === '\\_' ? '_' : ' ')
}

export function isValidValue(input: string): boolean {
  const parts = segment(input, ';')
  return input.trim().length > 0 && parts?.length === 1
    && !input.includes('${') && !input.includes('{') && !input.includes('}')
}
