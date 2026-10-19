import { get } from './paths'

export function clone<T>(value: T): T {
  if (value === null || typeof value !== 'object') { return value }
  if (value instanceof Date) { return new Date(value) as T }
  const prototype = Object.getPrototypeOf(value)
  if (!Array.isArray(value) && prototype && value.constructor !== Object) { return value }
  const copy = Array.isArray(value) ? new Array(value.length) : Object.create(prototype)
  for (const key of Object.keys(value)) {
    copy[key] = clone((value as Record<string, unknown>)[key])
  }
  return copy
}

export function deepEqual(a: unknown, b: unknown, visited = new WeakMap<object, WeakSet<object>>()): boolean {
  if (a === b) { return true }
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') { return Object.is(a, b) }
  if (a instanceof Date && b instanceof Date) { return Object.is(a.getTime(), b.getTime()) }
  const aKeys = Object.keys(a)
  const bKeys = Object.keys(b)
  if (aKeys.length !== bKeys.length) { return false }
  if (!aKeys.length) {
    if (Array.isArray(a) || Array.isArray(b)) { return Array.isArray(a) === Array.isArray(b) }
    return (Object.getPrototypeOf(a) === Object.prototype || Object.getPrototypeOf(a) === null)
      && (Object.getPrototypeOf(b) === Object.prototype || Object.getPrototypeOf(b) === null)
  }
  if (visited.get(a)?.has(b)) { return true }
  const partners = visited.get(a) ?? new WeakSet<object>()
  partners.add(b)
  visited.set(a, partners)
  return aKeys.every((key) => key in b && deepEqual(
    (a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key], visited,
  ))
}

function traversable(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object'
    && (Array.isArray(value) || Object.getPrototypeOf(value) === Object.prototype)
}

export function dirtyTree(defaults: unknown, values: unknown): unknown {
  if (deepEqual(defaults, values)) { return undefined }
  if (!traversable(defaults) && !traversable(values)) { return true }
  const before = traversable(defaults) ? defaults : {}
  const after = traversable(values) ? values : {}
  const result: Record<string, unknown> | unknown[] = Array.isArray(defaults) || Array.isArray(values) ? [] : {}
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const dirty = dirtyTree(before[key], after[key])
    if (dirty !== undefined) { Reflect.set(result, key, dirty) }
  }
  return Object.keys(result).length ? result : undefined
}

export function lookupError(errors: Record<string, unknown>, name: string): { name: string; error?: unknown } {
  const parts = name.split('.')
  while (parts.length) {
    const currentName = parts.join('.')
    const error = get(errors, currentName)
    if (error && typeof error === 'object') {
      if ('type' in error || (currentName === name && 'message' in error)) {
        return { name: currentName, error }
      }
      if ('root' in error && error.root && typeof error.root === 'object' && 'type' in error.root) {
        return { name: `${currentName}.root`, error: error.root }
      }
    }
    parts.pop()
  }
  return { name }
}
