import { afterEach, describe, expect, it, vi } from 'vitest'
import { createJSONStorage, persist } from 'zustand/middleware'
import { createStore } from 'zustand/vanilla'
import type { StateCreator } from 'zustand/vanilla'
import { decodeCount, syncPersist } from './syncPersist'

type Counter = { count: number; transient: string; increment: () => void }
const initialize: StateCreator<Counter> = (set) => ({
  count: 0,
  transient: 'fresh',
  increment: () => set((state) => ({ count: state.count + 1 })),
})

function createLearning(name: string) {
  return createStore(syncPersist(initialize, {
    name, storage: localStorage, partialize: (state) => ({ count: state.count }), decode: decodeCount,
  }))
}

function createOriginal(name: string) {
  return createStore(persist(initialize, {
    name, storage: createJSONStorage(() => localStorage),
    partialize: (state) => ({ count: state.count }),
  }))
}

afterEach(() => {
  localStorage.clear()
  vi.restoreAllMocks()
})

describe.each([['learning', createLearning], ['zustand', createOriginal]] as const)(
  '%s sync persistence', (_label, makeStore) => {
    it('persist: empty storage -> creation does not save the default state', () => {
      const store = makeStore('counter')

      expect(store.getState().count).toBe(0)
      expect(localStorage.getItem('counter')).toBeNull()
    })

    it('persist: stored count -> shallow restore preserves unsaved fields and actions', () => {
      localStorage.setItem('counter', JSON.stringify({ state: { count: 4 }, version: 0 }))

      const store = makeStore('counter')

      expect(store.getState().count).toBe(4)
      expect(store.getState().transient).toBe('fresh')
      expect(typeof store.getState().increment).toBe('function')
      expect(store.getInitialState().count).toBe(0)
    })

    it('persist: action and external update -> partialized JSON is written on both paths', () => {
      const store = makeStore('counter')

      store.getState().increment()
      store.setState({ count: 5, transient: 'temporary' })

      expect(JSON.parse(localStorage.getItem('counter')!)).toEqual({
        state: { count: 5 }, version: 0,
      })
      expect(makeStore('counter').getState().count).toBe(5)
    })
  },
)

it('syncPersist: identical update sequence -> stored payload and restored fields match real persist', () => {
  function run(makeStore: typeof createLearning, key: string) {
    const store = makeStore(key)
    store.getState().increment()
    store.setState({ count: 8, transient: 'discard me' })
    const restored = makeStore(key).getState()
    return {
      payload: JSON.parse(localStorage.getItem(key)!),
      count: restored.count,
      transient: restored.transient,
    }
  }

  expect(run(createLearning, 'learning')).toEqual(run(createOriginal, 'original'))
})

it('syncPersist: version mismatch with migration -> converted data is saved under new version', () => {
  const migrate = (value: unknown, oldVersion: number) => {
    expect(oldVersion).toBe(1)
    return { count: decodeCount(value).count + 10 }
  }
  for (const name of ['learning', 'original']) {
    localStorage.setItem(name, JSON.stringify({ state: { count: 2 }, version: 1 }))
  }
  const options = { version: 2, partialize: (state: Counter) => ({ count: state.count }), migrate }

  const learning = createStore(syncPersist(initialize, {
    ...options, name: 'learning', storage: localStorage, decode: decodeCount,
  }))
  const original = createStore(persist(initialize, {
    ...options, name: 'original', storage: createJSONStorage(() => localStorage),
  }))

  expect(learning.getState().count).toBe(original.getState().count)
  expect(JSON.parse(localStorage.getItem('learning')!)).toEqual({
    state: { count: 12 }, version: 2,
  })
  expect(localStorage.getItem('learning')).toBe(localStorage.getItem('original'))
})

it('syncPersist: version mismatch without migration -> initial state is retained', () => {
  localStorage.setItem('counter', JSON.stringify({ state: { count: 9 }, version: 1 }))

  const store = createLearning('counter')

  expect(store.getState().count).toBe(0)
})

it('syncPersist: malformed persisted field -> decoder rejects the invalid value', () => {
  localStorage.setItem('counter', JSON.stringify({ state: { count: 'wrong' }, version: 0 }))

  expect(() => createLearning('counter')).toThrow('Persisted count must be a number')
})

it('real persist: default shallow merge -> saved nested object replaces current nested defaults', () => {
  localStorage.setItem('nested', JSON.stringify({ state: { profile: { name: 'Lin' } }, version: 0 }))

  const store = createStore(persist(() => ({ profile: { name: 'Ada', role: 'reader' } }), {
    name: 'nested', storage: createJSONStorage(() => localStorage),
  }))

  expect(store.getState().profile).toEqual({ name: 'Lin' })
})

it('createJSONStorage: storage getter throws -> adapter is unavailable rather than throwing', () => {
  const storage = createJSONStorage(() => { throw new Error('unavailable') })

  expect(storage).toBeUndefined()
})
