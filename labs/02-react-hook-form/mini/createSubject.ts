export function createSubject<T>() {
  const listeners = new Set<(event: T) => void>()
  return {
    next(event: T) {
      for (const listener of [...listeners]) {
        listener(event)
      }
    },
    subscribe(listener: (event: T) => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }
}
