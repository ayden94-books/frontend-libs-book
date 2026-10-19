import type { Creator, Store, Update } from '../02-vanilla/createStore'

export type LogEntry<T> = { name: string; phase: 'before' | 'after'; state: T }

export function logger<T>(
  initialize: Creator<T>,
  write: (entry: LogEntry<T>) => void,
  name = 'logger',
): Creator<T> {
  return (set, get, api) => {
    const wrapped: Store<T>['setState'] = (update: Update<T>, replace?: boolean) => {
      write({ name, phase: 'before', state: get() })
      if (replace) {
        set(update as T | ((state: T) => T), true)
      } else {
        set(update, replace)
      }
      write({ name, phase: 'after', state: get() })
    }
    api.setState = wrapped
    return initialize(wrapped, get, api)
  }
}

export function createHistory<T>() {
  const past: T[] = []
  let restore: (() => boolean) | undefined
  const middleware = (initialize: Creator<T>): Creator<T> => (set, get, api) => {
    const wrapped: Store<T>['setState'] = (update: Update<T>, replace?: boolean) => {
      const previous = get()
      if (replace) {
        set(update as T | ((state: T) => T), true)
      } else {
        set(update, replace)
      }
      if (!Object.is(previous, get())) {
        past.push(previous)
      }
    }
    api.setState = wrapped
    restore = () => {
      if (past.length === 0) {
        return false
      }
      const previous = past.pop() as T
      set(previous, true)
      return true
    }
    return initialize(wrapped, get, api)
  }
  return {
    middleware,
    undo: () => restore?.() ?? false,
    getHistory: (): readonly T[] => past.slice(),
  }
}
