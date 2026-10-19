export type Listener = () => void

export type Subscribable<T> = {
  getSnapshot: () => T
  getServerSnapshot: () => T
  set: (nextSnapshot: T) => void
  subscribe: (listener: Listener) => () => void
}

export function createSubscribable<T>(initialSnapshot: T): Subscribable<T> {
  let snapshot = initialSnapshot
  const listeners = new Set<Listener>()

  return {
    getSnapshot: () => snapshot,
    getServerSnapshot: () => initialSnapshot,
    set(nextSnapshot) {
      if (Object.is(snapshot, nextSnapshot)) {
        return
      }

      snapshot = nextSnapshot

      // 이번 알림의 후보를 고정하고, 차례 전에 해제된 구독은 건너뛴다.
      for (const listener of [...listeners]) {
        if (listeners.has(listener)) {
          listener()
        }
      }
    },
    subscribe(listener) {
      listeners.add(listener)

      return () => {
        listeners.delete(listener)
      }
    },
  }
}
