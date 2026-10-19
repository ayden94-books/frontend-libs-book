import { combine, devtools, redux, subscribeWithSelector } from 'zustand/middleware'
import { immer } from 'zustand/middleware/immer'
import { createStore } from 'zustand/vanilla'

export function createCombinedCounter() {
  return createStore(combine({ count: 0 }, (set) => ({
    increment: () => set((state) => ({ count: state.count + 1 })),
  })))
}

export type CounterAction = { type: 'add'; amount: number } | { type: 'reset' }

export function createReducerCounter() {
  return createStore(redux(
    (state: { count: number }, action: CounterAction) => {
      return action.type === 'add'
        ? { count: state.count + action.amount }
        : { count: 0 }
    },
    { count: 0 },
  ))
}

export function createSelectedCounter() {
  return createStore(subscribeWithSelector(() => ({ count: 0, noise: 0 })))
}

type NestedCounter = { profile: { visits: number }; visit: () => void }

export function createImmerCounter() {
  return createStore<NestedCounter>()(immer((set) => ({
    profile: { visits: 0 },
    visit: () => set((draft) => { draft.profile.visits += 1 }),
  })))
}

export function createDebugCounter() {
  return createStore<{ count: number; increment: () => void }>()(
    devtools(immer((set) => ({
      count: 0,
      increment: () => set((draft) => { draft.count += 1 }, false, 'counter/increment'),
    })), { name: 'book-counter', enabled: true, anonymousActionType: 'external' }),
  )
}
