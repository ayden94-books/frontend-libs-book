import { createStore } from 'zustand/vanilla'
import type { StoreApi } from 'zustand/vanilla'

type Session = { user: string | null }

export function createSessionStore() {
  return createStore<Session>(() => ({ user: null }))
}

export const sharedSessionStore = createSessionStore()

export function beginRequest(store: StoreApi<Session>, user: string) {
  store.setState({ user })
  return () => store.getState().user
}

export function resetStore<T>(store: StoreApi<T>) {
  store.setState(store.getInitialState(), true)
}
