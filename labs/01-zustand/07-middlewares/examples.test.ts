import { afterEach, expect, it, vi } from 'vitest'
import {
  createCombinedCounter, createDebugCounter, createImmerCounter,
  createReducerCounter, createSelectedCounter,
} from './examples'

const extensionDescriptor = Object.getOwnPropertyDescriptor(window, '__REDUX_DEVTOOLS_EXTENSION__')

afterEach(() => {
  if (extensionDescriptor) {
    Object.defineProperty(window, '__REDUX_DEVTOOLS_EXTENSION__', extensionDescriptor)
  } else {
    Reflect.deleteProperty(window, '__REDUX_DEVTOOLS_EXTENSION__')
  }
})

it('combine: increment -> initial data and generated action remain in one state', () => {
  const store = createCombinedCounter()

  store.getState().increment()

  expect(store.getState().count).toBe(1)
  expect(typeof store.getState().increment).toBe('function')
})

it('redux: dispatch from API and state -> reducer changes state and returns the action', () => {
  const store = createReducerCounter()
  const action = { type: 'add', amount: 3 } as const

  const returned = store.dispatch(action)
  store.getState().dispatch({ type: 'add', amount: 2 })

  expect(returned).toBe(action)
  expect(store.getState().count).toBe(5)
  expect(store.dispatchFromDevtools).toBe(true)
})

it('subscribeWithSelector: unrelated changes and unsubscribe -> only selected change is observed', () => {
  const store = createSelectedCounter()
  const listener = vi.fn()
  const unsubscribe = store.subscribe((state) => state.count, listener, { fireImmediately: true })

  store.setState({ noise: 1 })
  store.setState({ count: 2 })
  unsubscribe()
  store.setState({ count: 3 })

  expect(listener.mock.calls).toEqual([[0, 0], [2, 0]])
})

it('subscribeWithSelector: custom equality -> comparison keeps the last emitted slice', () => {
  const store = createSelectedCounter()
  const listener = vi.fn()
  store.subscribe((state) => state.count, listener, {
    equalityFn: (previous, next) => Math.abs(previous - next) < 1,
  })

  store.setState({ count: 0.5 })
  store.setState({ count: 1 })

  expect(listener.mock.calls).toEqual([[1, 0]])
})

it('immer: nested draft update -> previous snapshot remains unchanged', () => {
  const store = createImmerCounter()
  const previous = store.getState()

  store.getState().visit()

  expect(store.getState().profile.visits).toBe(1)
  expect(previous.profile.visits).toBe(0)
  expect(store.getState().profile).not.toBe(previous.profile)
})

it('devtools: extension absent -> state updates still work', () => {
  Reflect.deleteProperty(window, '__REDUX_DEVTOOLS_EXTENSION__')
  const store = createDebugCounter()

  store.getState().increment()

  expect(store.getState().count).toBe(1)
})

it('devtools: fake connection -> explicit and fallback action names accompany current state', () => {
  const connection = {
    init: vi.fn(),
    send: vi.fn(),
    subscribe: vi.fn(() => () => {}),
    unsubscribe: vi.fn(),
  }
  const connect = vi.fn(() => connection)
  Object.defineProperty(window, '__REDUX_DEVTOOLS_EXTENSION__', {
    configurable: true, value: { connect },
  })
  const store = createDebugCounter()

  store.getState().increment()
  store.setState({ count: 5 })

  expect(connect).toHaveBeenCalledWith({ name: 'book-counter' })
  expect(connection.init).toHaveBeenCalledWith(store.getInitialState())
  expect(connection.send.mock.calls.map(([action]) => action)).toEqual([
    { type: 'counter/increment' }, { type: 'external' },
  ])
  expect(connection.send.mock.lastCall?.[1].count).toBe(5)
  store.devtools.cleanup()
  expect(connection.unsubscribe).toHaveBeenCalledTimes(1)
})
