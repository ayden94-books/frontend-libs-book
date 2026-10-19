const forbiddenKeys = ['__proto__', 'constructor', 'prototype']
const isKey = (path: string) => /^\w*$/.test(path)
const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value) && !(value instanceof Date)

export function stringToPath(path: string) {
  return path.split(/[.[\]'"]/).filter(Boolean)
}

export function get(target: unknown, path: string, fallback?: unknown): unknown {
  if (!path || !isObject(target)) { return fallback }
  const keys = isKey(path) ? [path] : stringToPath(path)
  if (keys.some((key) => forbiddenKeys.includes(key))) { return fallback }
  let result: unknown = target
  for (const key of keys) {
    result = result == null ? undefined : (result as Record<string, unknown>)[key]
  }
  return result === undefined || result === target
    ? target[path] === undefined ? fallback : target[path]
    : result
}

export function set(target: Record<string, unknown>, path: string, value: unknown) {
  const keys = isKey(path) ? [path] : stringToPath(path)
  let current = target
  for (let index = 0; index < keys.length; index++) {
    const key = keys[index]
    if (forbiddenKeys.includes(key)) { return }
    if (index === keys.length - 1) {
      current[key] = value
    } else {
      const existing = current[key]
      current[key] = isObject(existing) || Array.isArray(existing)
        ? existing : !Number.isNaN(+keys[index + 1]) ? [] : {}
      current = current[key] as Record<string, unknown>
    }
  }
}

export function unset(target: Record<string, unknown>, path: string) {
  if (Object.hasOwn(target, path)) { delete target[path]; return }
  const keys = isKey(path) ? [path] : stringToPath(path)
  if (keys.some((key) => forbiddenKeys.includes(key))) { return }
  const parents: { container: Record<string, unknown>; key: string }[] = []
  let current: unknown = target
  for (const key of keys) {
    if (current == null) { return }
    const container = current as Record<string, unknown>
    parents.push({ container, key })
    current = container[key]
  }
  for (let index = parents.length - 1; index >= 0; index--) {
    const { container, key } = parents[index]
    delete container[key]
    const empty = Array.isArray(container)
      ? Object.keys(container).every((item) => (container as Record<string, unknown>)[item] === undefined)
      : isObject(container) && Object.keys(container).length === 0
    if (!empty) { break }
  }
}
