import { describe, expect, it, vi } from 'vitest'
import { createStore as realCreateStore } from 'zustand/vanilla'
import { createStore } from './createStore'
import { createCell, createObservableCell } from './storeSteps'

it('cell: replacement -> read returns the replacement', () => {
  const cell = createCell(0)

  cell.setState(1)

  expect(cell.getState()).toBe(1)
})

it('observable cell: same value and unsubscribe -> only a distinct subscribed update notifies', () => {
  const cell = createObservableCell(0)
  const listener = vi.fn()
  const unsubscribe = cell.subscribe(listener)

  cell.setState(0)
  cell.setState(1)
  unsubscribe()
  cell.setState(2)

  expect(listener).toHaveBeenCalledTimes(1)
})

const factories: Array<[string, typeof createStore]> = [
  ['learning', createStore],
  ['zustand', realCreateStore],
]

describe.each(factories)('%s store', (_label, makeStore) => {
  it('setState: partial update -> shallow merge preserves other fields and previous state', () => {
    const profile = { name: 'Ada', role: 'reader' }
    const initial = { count: 0, profile }
    const store = makeStore(() => initial)
    const listener = vi.fn()
    store.subscribe(listener)

    store.setState({ count: 1 })

    expect(store.getState()).toEqual({ count: 1, profile })
    expect(store.getState().profile).toBe(profile)
    expect(listener).toHaveBeenCalledWith(store.getState(), initial)
    expect(store.getInitialState()).toBe(initial)
  })

  it('setState: nested object update -> replacement does not deep merge', () => {
    const store = makeStore<{ profile: { name: string; role?: string } }>(
      () => ({ profile: { name: 'Ada', role: 'reader' } }),
    )

    store.setState({ profile: { name: 'Lin' } })

    expect(store.getState()).toEqual({ profile: { name: 'Lin' } })
  })

  it('setState: same reference versus same fields -> only the new reference notifies', () => {
    const store = makeStore(() => ({ count: 0 }))
    const listener = vi.fn()
    store.subscribe(listener)

    store.setState(store.getState())
    store.setState({ count: 0 })

    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('setState: updater receives current state -> sequential increments accumulate', () => {
    const store = makeStore(() => ({ count: 0 }))

    store.setState((state) => ({ count: state.count + 1 }))
    store.setState((state) => ({ count: state.count + 1 }))

    expect(store.getState().count).toBe(2)
  })

  it('setState: replace true -> omitted keys disappear', () => {
    const store = makeStore<{ a: number } | { b: number }>(() => ({ a: 1 }))

    store.setState({ b: 2 }, true)

    expect(store.getState()).toEqual({ b: 2 })
  })

  it('setState: primitive and null -> values replace automatically', () => {
    const store = makeStore<number | null>(() => 1)

    store.setState(2)
    expect(store.getState()).toBe(2)
    store.setState(null)

    expect(store.getState()).toBeNull()
  })

  it('setState: NaN and signed zero -> Object.is controls notifications', () => {
    const store = makeStore(() => NaN)
    const listener = vi.fn()
    store.subscribe(listener)

    store.setState(NaN)
    store.setState(0)
    store.setState(-0)

    expect(listener).toHaveBeenCalledTimes(2)
    expect(Object.is(store.getState(), -0)).toBe(true)
  })

  it('subscribe: unsubscribe -> later changes do not reach the removed listener', () => {
    const store = makeStore(() => 0)
    const listener = vi.fn()
    const unsubscribe = store.subscribe(listener)

    store.setState(1)
    unsubscribe()
    store.setState(2)

    expect(listener.mock.calls).toEqual([[1, 0]])
  })
})

it('createStore: identical commands -> learning and original produce identical transitions', () => {
  function run(makeStore: typeof createStore) {
    const store = makeStore(() => ({ count: 0, label: 'a' }))
    const changes: Array<[number, number]> = []
    const unsubscribe = store.subscribe((next, previous) => {
      changes.push([next.count, previous.count])
    })
    store.setState({ count: 2 })
    store.setState((state) => ({ count: state.count + 3 }))
    store.setState(store.getState())
    unsubscribe()
    store.setState({ count: 9, label: 'z' }, true)
    return { state: store.getState(), initial: store.getInitialState(), changes }
  }

  expect(run(createStore)).toEqual(run(realCreateStore))
})
