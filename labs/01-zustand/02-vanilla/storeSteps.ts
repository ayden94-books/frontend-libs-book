export function createCell<T>(initial: T) {
  let state = initial
  return {
    getState: () => state,
    setState: (next: T) => { state = next },
  }
}

export function createObservableCell<T>(initial: T) {
  let state = initial
  const listeners = new Set<() => void>()
  return {
    getState: () => state,
    setState(next: T) {
      if (Object.is(state, next)) {
        return
      }
      state = next
      listeners.forEach((listener) => listener())
    },
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }
}
