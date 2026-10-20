import { expect, expectTypeOf, it, vi } from 'vitest'
import { combine } from 'zustand/middleware'
import { createStore } from 'zustand/vanilla'
import type { StateCreator, StoreApi } from 'zustand/vanilla'
import { logger } from './logger'

type Counter = { count: number; increment: () => void }
const counter: StateCreator<Counter> = (set) => ({
  count: 0,
  increment: () => set((state) => ({ count: state.count + 1 })),
})

it('combine은 설정할 때 초기화하지 않고 스토어를 만들 때 추가 상태를 계산한다', () => {
  const additional = vi.fn(() => ({ label: 'ready' }))
  const initialize = combine({ count: 0 }, additional)
  expect(additional).not.toHaveBeenCalled()

  const store = createStore(initialize)

  expect(additional).toHaveBeenCalledTimes(1)
  expect(store.getState()).toEqual({ count: 0, label: 'ready' })
})

it('combine이 받은 추가 상태 함수는 원본 스토어의 API를 그대로 받는다', () => {
  const received: unknown[] = []
  const store = createStore(combine({ count: 0 }, (set, get, api) => {
    received.push(set, get, api)
    return { increment: () => set((state) => ({ count: state.count + 1 })) }
  }))

  store.getState().increment()

  expect(received).toEqual([store.setState, store.getState, store])
  expect(store.getState().count).toBe(1)
})

it('combine에서 키가 겹치면 추가 상태의 값과 타입이 초기 데이터보다 우선한다', () => {
  const initial = { count: 0 }

  const store = createStore(combine(initial, () => ({ count: 'ready' })))

  expect(store.getState().count).toBe('ready')
  expectTypeOf(store.getState().count).toEqualTypeOf<string>()
  expect(initial.count).toBe(0)
})

it('combine 안의 get은 실행 중에는 추가한 액션까지 포함한 실제 상태를 읽는다', () => {
  const store = createStore(combine({ count: 0 }, (_set, get) => ({
    keys: () => Object.keys(get()),
  })))

  const keys = store.getState().keys()

  expect(keys).toEqual(['count', 'keys'])
})

it('set만 감싼 비교용 로거는 액션을 기록하지만 외부 API 갱신은 기록하지 않는다', () => {
  const entries: Array<[string, number]> = []
  const store = createStore(logger(counter, (phase, state) => entries.push([phase, state.count])))

  store.getState().increment()
  store.setState({ count: 2 })

  expect(entries).toEqual([['before', 0], ['after', 1]])
  expect(store.getState().count).toBe(2)
})

it('로거를 중첩하면 내부 액션의 set은 안쪽 래퍼에서 바깥 래퍼 순서로 들어간다', () => {
  const calls: string[] = []
  const store = createStore(logger(logger(counter,
    (phase) => calls.push('B:' + phase)),
    (phase) => calls.push('A:' + phase)))

  store.getState().increment()

  expect(calls).toEqual(['B:before', 'A:before', 'A:after', 'B:after'])
})

it('같은 combine 초기화 함수를 재사용해도 생성한 스토어는 서로 독립적이다', () => {
  const initialize = combine({ count: 0 }, (set) => ({
    increment: () => set((state) => ({ count: state.count + 1 })),
  }))
  const first = createStore(initialize)
  const second = createStore(initialize)
  const api: StoreApi<ReturnType<typeof first.getState>> = first

  api.getState().increment()

  expect(first.getState().count).toBe(1)
  expect(second.getState().count).toBe(0)
})
