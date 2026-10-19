import { atRule, decl, rule, type AstNode } from './ast'
import { segment } from './segment'

export function parseCss(input: string): AstNode[] {
  let position = 0

  function statement(text: string): AstNode {
    if (text.startsWith('@')) {
      const match = /^(@[\w-]+)(?:\s+([\s\S]*))?$/.exec(text)
      if (!match) {
        throw new Error(`Invalid at-rule: ${text}`)
      }
      return atRule(match[1], match[2] ?? '', null)
    }
    const parts = segment(text, ':')
    if (!parts || parts.length < 2 || !/^--[\w*-]+$|^-?[a-zA-Z][\w-]*$/.test(parts[0].trim())) {
      throw new Error(`Invalid declaration: ${text}`)
    }
    const value = parts.slice(1).join(':').trim()
    const important = /!\s*important$/i.test(value)
    return decl(parts[0].trim(), value.replace(/!\s*important$/i, '').trimEnd(), important)
  }

  function block(isNested: boolean): AstNode[] {
    const nodes: AstNode[] = []
    let buffer = ''
    let quote = ''
    const brackets: string[] = []

    function flush() {
      if (buffer.trim()) {
        nodes.push(statement(buffer.trim()))
      }
      buffer = ''
    }

    while (position < input.length) {
      const char = input[position++]
      if (char === '\\') {
        if (position === input.length) {
          throw new Error('Unfinished escape')
        }
        buffer += char + input[position++]
        continue
      }
      if (quote) {
        buffer += char
        if (char === quote) {
          quote = ''
        }
        continue
      }
      if (char === '"' || char === "'") {
        quote = char
        buffer += char
        continue
      }
      if (char === '/' && input[position] === '*') {
        const end = input.indexOf('*/', position + 1)
        if (end < 0) {
          throw new Error('Unclosed comment')
        }
        position = end + 2
        continue
      }
      if (char === '(' || char === '[') {
        brackets.push(char === '(' ? ')' : ']')
      } else if (char === ')' || char === ']') {
        if (brackets.pop() !== char) {
          throw new Error('Unbalanced brackets')
        }
      }
      if (brackets.length === 0 && char === '{') {
        const head = buffer.trim()
        if (!head) {
          throw new Error('Missing block prelude')
        }
        buffer = ''
        const children = block(true)
        if (head.startsWith('@')) {
          const node = statement(head)
          if (node.kind !== 'at-rule') {
            throw new Error('Expected at-rule')
          }
          node.nodes = children
          nodes.push(node)
        } else {
          nodes.push(rule(head, children))
        }
        continue
      }
      if (brackets.length === 0 && char === ';') {
        flush()
        continue
      }
      if (brackets.length === 0 && char === '}') {
        if (!isNested) {
          throw new Error('Unexpected closing brace')
        }
        flush()
        return nodes
      }
      buffer += char
    }
    if (quote || brackets.length > 0 || isNested) {
      throw new Error('Unclosed string, bracket, or block')
    }
    flush()
    return nodes
  }

  return block(false)
}
