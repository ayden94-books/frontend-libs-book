import type { StateCreator } from 'zustand/vanilla'

export function logger<T>(
  initialize: StateCreator<T, [], []>,
  record: (phase: 'before' | 'after', state: T) => void,
): StateCreator<T, [], []> {
  return (set, get, api) => {
    const loggedSet: typeof set = (...args) => {
      record('before', get())
      set(...(args as Parameters<typeof set>))
      record('after', get())
    }
    return initialize(loggedSet, get, api)
  }
}
