import { useCallback, useEffect, useSyncExternalStore } from 'react'
import { useStore } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import type { StateStorage } from 'zustand/middleware'
import { createStore } from 'zustand/vanilla'

export function createPersistedCounter(storage: StateStorage, initialCount = 0, skipHydration = true) {
  return createStore(persist(() => ({ count: initialCount }), {
    name: 'counter',
    storage: createJSONStorage<{ count: number }>(() => storage),
    skipHydration,
  }))
}

export type PersistedCounter = ReturnType<typeof createPersistedCounter>

export function useHasHydrated(store: PersistedCounter) {
  const subscribe = useCallback((notify: () => void) => {
    const stopStart = store.persist.onHydrate(notify)
    const stopFinish = store.persist.onFinishHydration(notify)
    return () => { stopStart(); stopFinish() }
  }, [store])
  return useSyncExternalStore(subscribe, store.persist.hasHydrated, () => false)
}

export function HydratedCounter({ store }: { store: PersistedCounter }) {
  const hydrated = useHasHydrated(store)
  const count = useStore(store, (state) => state.count)
  useEffect(() => { void store.persist.rehydrate() }, [store])
  return <output>{hydrated ? `count:${count}` : 'restoring'}</output>
}

export function CounterSnapshot({ store }: { store: PersistedCounter }) {
  const count = useStore(store, (state) => state.count)
  return <output>count:{count}</output>
}
