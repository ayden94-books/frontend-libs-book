import { createContext, useContext, useState } from 'react'
import type { ReactNode } from 'react'
import { useStore } from 'zustand'
import { createStore } from 'zustand/vanilla'
import type { StoreApi } from 'zustand/vanilla'

export type Counter = { count: number; increment: () => void }

export function createCounterStore(initialCount = 0) {
  return createStore<Counter>()((set) => ({
    count: initialCount,
    increment: () => set((state) => ({ count: state.count + 1 })),
  }))
}

const CounterContext = createContext<StoreApi<Counter> | null>(null)

export function CounterProvider({
  initialCount = 0, children,
}: { initialCount?: number; children: ReactNode }) {
  const [store] = useState(() => createCounterStore(initialCount))
  return <CounterContext.Provider value={store}>{children}</CounterContext.Provider>
}

export function useCounter<U>(selector: (state: Counter) => U): U {
  const store = useContext(CounterContext)
  if (!store) {
    throw new Error('CounterProvider is required')
  }
  return useStore(store, selector)
}

export function ScopedCounter({ label }: { label: string }) {
  const count = useCounter((state) => state.count)
  const increment = useCounter((state) => state.increment)
  return <button onClick={increment}>{label}:{count}</button>
}
