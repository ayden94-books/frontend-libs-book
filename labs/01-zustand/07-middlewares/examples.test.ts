import { afterEach, expect, it, vi } from 'vitest'
import { devtools } from 'zustand/middleware'
import { createStore } from 'zustand/vanilla'
import {
  createDebugCounter, createImmerCounter,
  createReducerCounter, createSelectedCounter,
} from './examples'

const extensionDescriptor = Object.getOwnPropertyDescriptor(window, '__REDUX_DEVTOOLS_EXTENSION__')

afterEach(() => {
  vi.unstubAllGlobals()
  if (extensionDescriptor) {
    Object.defineProperty(window, '__REDUX_DEVTOOLS_EXTENSION__', extensionDescriptor)
  } else {
    Reflect.deleteProperty(window, '__REDUX_DEVTOOLS_EXTENSION__')
  }
})

it('redux의 API와 상태 dispatch는 같은 리듀서를 실행하고 입력 액션을 반환한다', () => {
  const store = createReducerCounter()
  const action = { type: 'add', amount: 3 } as const

  const returned = store.dispatch(action)
  store.getState().dispatch({ type: 'add', amount: 2 })

  expect(returned).toBe(action)
  expect(store.getState().count).toBe(5)
  expect(store.dispatchFromDevtools).toBe(true)
})

it('선택 구독은 관련 없는 변경을 건너뛰고 해제 뒤에는 알리지 않는다', () => {
  const store = createSelectedCounter()
  const listener = vi.fn()
  const unsubscribe = store.subscribe((state) => state.count, listener, { fireImmediately: true })

  store.setState({ noise: 1 })
  store.setState({ count: 2 })
  unsubscribe()
  store.setState({ count: 3 })

  expect(listener.mock.calls).toEqual([[0, 0], [2, 0]])
})

it('선택 구독의 비교 기준은 마지막 입력이 아니라 마지막으로 알린 선택값이다', () => {
  const store = createSelectedCounter()
  const listener = vi.fn()
  store.subscribe((state) => state.count, listener, {
    equalityFn: (previous, next) => Math.abs(previous - next) < 1,
  })

  store.setState({ count: 0.5 })
  store.setState({ count: 1 })

  expect(listener.mock.calls).toEqual([[1, 0]])
})

it('immer의 중첩 draft 갱신은 이전 스냅샷을 보존한다', () => {
  const store = createImmerCounter()
  const previous = store.getState()

  store.getState().visit()

  expect(store.getState().profile.visits).toBe(1)
  expect(previous.profile.visits).toBe(0)
  expect(store.getState().profile).not.toBe(previous.profile)
})

it('devtools 확장이 없어도 상태 갱신은 동작한다', () => {
  Reflect.deleteProperty(window, '__REDUX_DEVTOOLS_EXTENSION__')
  const store = createDebugCounter()

  store.getState().increment()

  expect(store.getState().count).toBe(1)
})

it('devtools는 명시한 액션 이름과 기본 이름을 현재 상태와 함께 보낸다', () => {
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

it('fireImmediately 콜백은 원본 구독 등록 전에 실행된다', () => {
  const store = createSelectedCounter()
  const calls: Array<[number, number]> = []
  const stop = store.subscribe((state) => state.count, (next, previous) => {
    calls.push([next, previous])
    if (next === 0) store.setState({ count: 2 })
  }, { fireImmediately: true })

  store.setState({ count: 3 })

  expect(calls).toEqual([[0, 0], [3, 0]])
  stop()
})

it('immer의 아무것도 바꾸지 않는 draft는 새 상태 알림을 만들지 않는다', () => {
  const store = createImmerCounter()
  const initial = store.getState()
  const listener = vi.fn()
  store.subscribe(listener)

  store.setState(() => {})

  expect(store.getState()).toBe(initial)
  expect(listener).not.toHaveBeenCalled()
})

it.each([
  ['at api.setState (devtools.js:1:1)\nat async Object.increment (my app/store.js:2:1)', 'Object.increment'],
  ['api.setState@devtools.js:1:1\nincrement@app.js:2:1', 'increment'],
  ['at unknown (app.js:1:1)', 'anonymous'],
])('devtools는 주어진 스택 %s에서 호출자 이름 %s를 고른다', (stack, expected) => {
  const connection = {
    init: vi.fn(), send: vi.fn(), subscribe: vi.fn(), unsubscribe: vi.fn(),
  }
  Object.defineProperty(window, '__REDUX_DEVTOOLS_EXTENSION__', {
    configurable: true, value: { connect: () => connection },
  })
  const store = createStore(devtools(() => ({ count: 0 }), { enabled: true }))
  const NativeError = Error
  vi.stubGlobal('Error', class extends NativeError { stack = stack })

  store.setState({ count: 1 })
  vi.unstubAllGlobals()

  expect(connection.send).toHaveBeenCalledWith({ type: expected }, { count: 1 })
  store.devtools.cleanup()
})
