import { act, cleanup, render, screen } from '@testing-library/react'
import { hydrateRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { createJSONStorage, persist, unstable_ssrSafe } from 'zustand/middleware'
import { createStore } from 'zustand/vanilla'
import { createControlledStorage, deferred } from './controlledStorage'
import { CounterSnapshot, createPersistedCounter, HydratedCounter } from './HydratedCounter'

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.restoreAllMocks()
})

it('async hydration: pending read -> initial state persists until exact completion signal', async () => {
  const controlled = createControlledStorage()
  const store = createPersistedCounter(controlled.storage, 0, false)
  const finished = deferred<void>()
  const unsubscribe = store.persist.onFinishHydration(() => finished.resolve())
  render(<CounterSnapshot store={store} />)
  expect(store.persist.hasHydrated()).toBe(false)
  expect(screen.getByText('count:0')).toBeDefined()

  await act(async () => {
    controlled.reads[0].resolve(JSON.stringify({ state: { count: 7 }, version: 0 }))
    await finished.promise
  })

  expect(store.persist.hasHydrated()).toBe(true)
  expect(screen.getByText('count:7')).toBeDefined()
  expect(store.getInitialState().count).toBe(0)
  unsubscribe()
})

it('manual hydration: listeners registered before rehydrate -> lifecycle order and flags are observable', async () => {
  const controlled = createControlledStorage()
  const events: string[] = []
  const store = createStore(persist(() => ({ count: 0 }), {
    name: 'counter', skipHydration: true,
    storage: createJSONStorage<{ count: number }>(() => controlled.storage),
    onRehydrateStorage: (state) => {
      events.push(`before:${state.count}`)
      return (next, error) => events.push(error ? 'error' : `after:${next?.count}`)
    },
  }))
  const stopStart = store.persist.onHydrate((state) => events.push(`start:${state.count}`))
  const stopFinish = store.persist.onFinishHydration((state) => events.push(`finish:${state.count}`))
  expect(controlled.reads).toHaveLength(0)

  const hydration = store.persist.rehydrate()
  expect(store.persist.hasHydrated()).toBe(false)
  controlled.reads[0].resolve(JSON.stringify({ state: { count: 4 }, version: 0 }))
  await hydration

  expect(events).toEqual(['start:0', 'before:0', 'after:4', 'finish:4'])
  expect(store.persist.hasHydrated()).toBe(true)
  stopStart()
  stopFinish()
})

it('async hydration: read rejects -> error callback runs without a success finish event', async () => {
  const controlled = createControlledStorage()
  const after = vi.fn()
  const finish = vi.fn()
  const store = createStore(persist(() => ({ count: 0 }), {
    name: 'counter', skipHydration: true,
    storage: createJSONStorage<{ count: number }>(() => controlled.storage),
    onRehydrateStorage: () => after,
  }))
  store.persist.onFinishHydration(finish)
  const error = new Error('read failed')

  const hydration = store.persist.rehydrate()
  controlled.reads[0].reject(error)
  await hydration

  expect(after).toHaveBeenCalledWith(undefined, error)
  expect(finish).not.toHaveBeenCalled()
  expect(store.persist.hasHydrated()).toBe(false)
  expect(store.getState().count).toBe(0)
})

it('concurrent hydration: older read resolves last -> newer hydration remains authoritative', async () => {
  const controlled = createControlledStorage()
  const store = createPersistedCounter(controlled.storage)

  const first = store.persist.rehydrate()
  const second = store.persist.rehydrate()
  controlled.reads[1].resolve(JSON.stringify({ state: { count: 2 }, version: 0 }))
  await second
  controlled.reads[0].resolve(JSON.stringify({ state: { count: 1 }, version: 0 }))
  await first

  expect(store.getState().count).toBe(2)
})

it('SSR: synchronous restore differs from current state -> matching initial snapshots hydrate cleanly', async () => {
  const emptyStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} }
  const serverStore = createPersistedCounter(emptyStorage, 0, false)
  localStorage.setItem('counter', JSON.stringify({ state: { count: 9 }, version: 0 }))
  const clientStore = createPersistedCounter(localStorage, 0, false)
  const container = document.createElement('div')
  document.body.appendChild(container)
  container.innerHTML = renderToString(<CounterSnapshot store={serverStore} />)
  const recoverable = vi.fn()
  expect(container.textContent).toBe('count:0')
  expect(clientStore.getState().count).toBe(9)
  let root: ReturnType<typeof hydrateRoot> | undefined

  await act(async () => {
    root = hydrateRoot(container, <CounterSnapshot store={clientStore} />, {
      onRecoverableError: recoverable,
    })
  })

  expect(recoverable).not.toHaveBeenCalled()
  expect(container.textContent).toBe('count:9')
  await act(async () => { root?.unmount() })
  container.remove()
})

it('SSR: server and client initial snapshots differ -> hydration reports a mismatch', async () => {
  const emptyStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} }
  const serverStore = createPersistedCounter(emptyStorage, 0)
  const clientStore = createPersistedCounter(emptyStorage, 1)
  const container = document.createElement('div')
  document.body.appendChild(container)
  container.innerHTML = renderToString(<CounterSnapshot store={serverStore} />)
  const recoverable = vi.fn()
  let root: ReturnType<typeof hydrateRoot> | undefined

  await act(async () => {
    root = hydrateRoot(container, <CounterSnapshot store={clientStore} />, {
      onRecoverableError: recoverable,
    })
  })

  expect(recoverable).toHaveBeenCalled()
  expect(container.textContent).toBe('count:1')
  await act(async () => { root?.unmount() })
  container.remove()
})

it('hydration gate: skipHydration and effect restore -> shared fallback precedes restored UI', async () => {
  const controlled = createControlledStorage()
  const serverStore = createPersistedCounter(controlled.storage)
  const clientStore = createPersistedCounter(controlled.storage)
  const finished = deferred<void>()
  clientStore.persist.onFinishHydration(() => finished.resolve())
  const container = document.createElement('div')
  document.body.appendChild(container)
  container.innerHTML = renderToString(<HydratedCounter store={serverStore} />)
  const recoverable = vi.fn()
  let root: ReturnType<typeof hydrateRoot> | undefined
  expect(container.textContent).toBe('restoring')
  expect(controlled.reads).toHaveLength(0)

  await act(async () => {
    root = hydrateRoot(container, <HydratedCounter store={clientStore} />, {
      onRecoverableError: recoverable,
    })
  })
  expect(controlled.reads).toHaveLength(1)
  expect(container.textContent).toBe('restoring')
  await act(async () => {
    controlled.reads[0].resolve(JSON.stringify({ state: { count: 5 }, version: 0 }))
    await finished.promise
  })

  expect(container.textContent).toBe('count:5')
  expect(recoverable).not.toHaveBeenCalled()
  await act(async () => { root?.unmount() })
  container.remove()
})

it('experimental ssrSafe: explicit SSR mode -> both action and external writes throw', () => {
  const store = createStore<{ count: number; increment: () => void }>()(
    unstable_ssrSafe((set) => ({
      count: 0, increment: () => set({ count: 1 }),
    }), true),
  )

  expect(() => store.getState().increment()).toThrow('Cannot set state of Zustand store in SSR')
  expect(() => store.setState({ count: 2 })).toThrow('Cannot set state of Zustand store in SSR')
  expect(store.getState().count).toBe(0)
})
