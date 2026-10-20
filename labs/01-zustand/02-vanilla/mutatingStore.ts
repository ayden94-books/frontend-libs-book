type Listener<T> = (state: T, previousState: T) => void

export function createMutatingStore<T extends object>(initial: T) {
  const state = initial
  const listeners = new Set<Listener<T>>()

  return {
    getState: () => state,
    setState(partial: Partial<T>) {
      const previousState = state
      Object.assign(state, partial)
      listeners.forEach((listener) => listener(state, previousState))
    },
    subscribe(listener: Listener<T>) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}
