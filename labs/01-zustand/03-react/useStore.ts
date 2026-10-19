import { useCallback, useDebugValue, useSyncExternalStore } from 'react'
import { createStore } from '../02-vanilla/createStore'
import type { Creator, Store } from '../02-vanilla/createStore'

export function useStore<T, U>(store: Store<T>, selector: (state: T) => U): U {
  const selected = useSyncExternalStore(
    store.subscribe,
    useCallback(() => selector(store.getState()), [store, selector]),
    useCallback(() => selector(store.getInitialState()), [store, selector]),
  )
  useDebugValue(selected)
  return selected
}

export type BoundStore<T> = Store<T> & {
  (): T
  <U>(selector: (state: T) => U): U
}

function bindStore<T>(initialize: Creator<T>): BoundStore<T> {
  const store = createStore(initialize)
  function useBoundStore(): T
  function useBoundStore<U>(selector: (state: T) => U): U
  function useBoundStore<U>(selector?: (state: T) => U): T | U {
    const select: (state: T) => T | U = selector ?? ((state: T) => state)
    return useStore(store, select)
  }
  return Object.assign(useBoundStore, store)
}

export function create<T>(): (initialize: Creator<T>) => BoundStore<T>
export function create<T>(initialize: Creator<T>): BoundStore<T>
export function create<T>(initialize?: Creator<T>) {
  return initialize ? bindStore(initialize) : bindStore<T>
}
