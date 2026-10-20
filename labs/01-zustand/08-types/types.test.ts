import { expect, expectTypeOf, it } from 'vitest'
import { devtools, redux, subscribeWithSelector } from 'zustand/middleware'
import { immer } from 'zustand/middleware/immer'
import { createStore } from 'zustand/vanilla'
import type { Mutate, StateCreator, StoreApi, StoreMutatorIdentifier } from 'zustand/vanilla'

type Counter = { count: number; increment: () => void }
type Action = { type: 'add'; amount: number }

it('Mutate의 빈 목록과 길이가 정해지지 않은 배열은 기본 API 타입을 유지한다', () => {
  expectTypeOf<Mutate<StoreApi<Counter>, []>>().toEqualTypeOf<StoreApi<Counter>>()
  expectTypeOf<Mutate<StoreApi<Counter>, [StoreMutatorIdentifier, unknown][]>>()
    .toEqualTypeOf<StoreApi<Counter>>()
})

it('redux 변환의 액션 타입은 실제 dispatch 인자와 반환값에 전달된다', () => {
  const store = createStore(redux(
    (state: { count: number }, action: Action) => ({ count: state.count + action.amount }),
    { count: 0 },
  ))
  type Changed = Mutate<StoreApi<{ count: number }>, [['zustand/redux', Action]]>
  expectTypeOf<Changed['dispatch']>().toEqualTypeOf<(action: Action) => Action>()
  expectTypeOf(store.dispatch).toEqualTypeOf<(action: Action) => Action>()
  const action: Action = { type: 'add', amount: 2 }

  const returned = store.dispatch(action)

  expect(returned).toBe(action)
  expect(store.getState().count).toBe(2)
})

it('입력 mutator에 devtools가 있으면 초기화 함수의 set이 액션 이름을 받는다', () => {
  const initialize: StateCreator<Counter, [['zustand/devtools', never]], []> = (set) => ({
    count: 0,
    increment: () => set({ count: 1 }, false, 'counter/increment'),
  })
  const store = createStore<Counter>()(devtools(initialize, { enabled: false }))

  store.getState().increment()

  expect(store.getState().count).toBe(1)
  expectTypeOf(store.getState()).toEqualTypeOf<Counter>()
  expect('$$storeMutators' in initialize).toBe(false)
})

it('출력 mutator 목록은 생성 뒤 공개 API에 선택 구독을 남긴다', () => {
  const initialize = subscribeWithSelector(() => ({ count: 0 }))
  expectTypeOf(initialize).toEqualTypeOf<StateCreator<
    { count: number }, [], [['zustand/subscribeWithSelector', never]]
  >>()
  const store = createStore(initialize)
  const values: number[] = []
  const stop = store.subscribe((state) => state.count, (count) => values.push(count))

  store.setState({ count: 3 })

  expect(values).toEqual([3])
  stop()
})

it('devtools와 immer를 합치면 draft와 액션 이름을 내부와 외부 갱신에 함께 쓴다', () => {
  const store = createStore<Counter>()(devtools(immer((set) => ({
    count: 0,
    increment: () => set((draft) => { draft.count += 1 }, false, 'increment'),
  })), { enabled: false }))
  const initial = store.getInitialState()

  store.getState().increment()
  store.setState((draft) => { draft.count += 2 }, false, 'external')

  expect(store.getState().count).toBe(3)
  expect(initial.count).toBe(0)
  expectTypeOf(store.getState()).toEqualTypeOf<Counter>()
})
