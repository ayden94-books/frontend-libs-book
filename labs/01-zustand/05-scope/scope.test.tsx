import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { CounterProvider, createCounterStore, ScopedCounter } from './ScopedCounter'
import { beginRequest, createSessionStore, resetStore, sharedSessionStore } from './requestStores'

afterEach(() => {
  cleanup()
  resetStore(sharedSessionStore)
})

it('module singleton: interleaved request writes -> earlier request reads the later user', () => {
  const finishA = beginRequest(sharedSessionStore, 'Ada')

  const finishB = beginRequest(sharedSessionStore, 'Lin')

  expect([finishA(), finishB()]).toEqual(['Lin', 'Lin'])
})

it('request factory: interleaved request writes -> each request retains its own user', () => {
  const finishA = beginRequest(createSessionStore(), 'Ada')

  const finishB = beginRequest(createSessionStore(), 'Lin')

  expect([finishA(), finishB()]).toEqual(['Ada', 'Lin'])
})

it('resetStore: immutable updates -> initial state and actions are restored', () => {
  const store = createCounterStore(4)
  const initial = store.getInitialState()
  store.getState().increment()

  resetStore(store)

  expect(store.getState()).toBe(initial)
  store.getState().increment()
  expect(store.getState().count).toBe(5)
})

it('Context store: two providers -> updating one leaves the other unchanged', () => {
  render(
    <>
      <CounterProvider initialCount={1}><ScopedCounter label="A" /></CounterProvider>
      <CounterProvider initialCount={9}><ScopedCounter label="B" /></CounterProvider>
    </>,
  )

  fireEvent.click(screen.getByRole('button', { name: 'A:1' }))

  expect(screen.getByRole('button', { name: 'A:2' })).toBeDefined()
  expect(screen.getByRole('button', { name: 'B:9' })).toBeDefined()
})

it('Context provider: parent rerenders with new initial prop -> mounted store keeps its state', () => {
  const view = render(
    <CounterProvider initialCount={1}><ScopedCounter label="A" /></CounterProvider>,
  )
  fireEvent.click(screen.getByRole('button'))

  view.rerender(
    <CounterProvider initialCount={99}><ScopedCounter label="A" /></CounterProvider>,
  )

  expect(screen.getByRole('button').textContent).toBe('A:2')
})
