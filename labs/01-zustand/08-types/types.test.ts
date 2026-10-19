import { expect, expectTypeOf, it } from 'vitest'
import { devtools, subscribeWithSelector } from 'zustand/middleware'
import { createStore } from 'zustand/vanilla'
import type { Mutate, StoreApi } from 'zustand/vanilla'
import { typedLogger } from './typedLogger'
import { withLabel } from './withLabel'

type Counter = { count: number; increment: () => void }

it('typed logger: internal and external updates -> state type and logging are preserved', () => {
  const records: number[] = []
  const store = createStore<Counter>()(
    typedLogger((set) => ({
      count: 0,
      increment: () => set((state) => ({ count: state.count + 1 })),
    }), (state) => records.push(state.count)),
  )

  store.getState().increment()
  store.setState({ count: 2 })

  expect(records).toEqual([1, 2])
  expectTypeOf(store.getState()).toEqualTypeOf<Counter>()
})

it('typed logger: selector middleware composition -> extended subscribe type survives', () => {
  const store = createStore<Counter>()(
    typedLogger(subscribeWithSelector((set) => ({
      count: 0,
      increment: () => set((state) => ({ count: state.count + 1 })),
    })), () => {}),
  )
  const values: number[] = []
  const unsubscribe = store.subscribe((state) => state.count, (count) => values.push(count))

  store.getState().increment()
  unsubscribe()

  expect(values).toEqual([1])
})

it('typed logger: devtools input mutator -> named set remains accepted', () => {
  const records: number[] = []
  const store = createStore<Counter>()(
    devtools(typedLogger((set) => ({
      count: 0,
      increment: () => set({ count: 1 }, false, 'counter/increment'),
    }), (state) => records.push(state.count)), { enabled: false }),
  )

  store.getState().increment()
  store.setState({ count: 2 }, false, 'counter/reset')

  expect(records).toEqual([1, 2])
})

it('withLabel: module augmentation -> inferred API and runtime both expose label', () => {
  const store = createStore(withLabel(() => ({ count: 0 }), 'counter'))

  expectTypeOf(store.label).toEqualTypeOf<string>()
  expectTypeOf<Mutate<StoreApi<{ count: number }>, [['book/label', number]]>['label']>()
    .toEqualTypeOf<number>()
  expect(store.label).toBe('counter')
  expect(store.getState()).toEqual({ count: 0 })
})
