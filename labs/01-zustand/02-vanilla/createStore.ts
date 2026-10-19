export type Update<T> = T | Partial<T> | ((state: T) => T | Partial<T>)

export interface Store<T> {
  getState: () => T
  getInitialState: () => T
  setState: {
    (update: Update<T>, replace?: false): void
    (update: T | ((state: T) => T), replace: true): void
  }
  subscribe: (listener: (state: T, previous: T) => void) => () => void
}

export type Creator<T> = (
  set: Store<T>['setState'],
  get: Store<T>['getState'],
  api: Store<T>,
) => T

export function createStore<T>(initialize: Creator<T>): Store<T> {
  let state: T
  const listeners = new Set<(state: T, previous: T) => void>()
  const setState: Store<T>['setState'] = (update: Update<T>, replace?: boolean) => {
    const next = typeof update === 'function'
      ? (update as (state: T) => T | Partial<T>)(state)
      : update
    if (Object.is(next, state)) {
      return
    }
    const previous = state
    state = (replace ?? (typeof next !== 'object' || next === null))
      ? next as T
      : Object.assign({}, state, next)
    listeners.forEach((listener) => listener(state, previous))
  }
  const getState = () => state
  const getInitialState = () => initialState
  const subscribe: Store<T>['subscribe'] = (listener) => {
    listeners.add(listener)
    return () => { listeners.delete(listener) }
  }
  const api = { getState, getInitialState, setState, subscribe }
  const initialState = (state = initialize(setState, getState, api))
  return api
}
