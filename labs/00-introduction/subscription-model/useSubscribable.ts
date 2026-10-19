import { useSyncExternalStore } from 'react'
import type { Subscribable } from './createSubscribable'

export function useSubscribable<T>(store: Subscribable<T>): T {
  return useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getServerSnapshot,
  )
}
