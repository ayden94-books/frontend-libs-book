import type { StateCreator } from 'zustand/vanilla'

declare module 'zustand/vanilla' {
  interface StoreMutators<S, A> {
    'book/label': Omit<S, 'label'> & { label: A }
  }
}

export function withLabel<T, A>(
  initialize: StateCreator<T, [], []>,
  label: A,
): StateCreator<T, [], [['book/label', A]]> {
  return (set, get, api) => {
    Object.assign(api, { label })
    return initialize(set, get, api)
  }
}
