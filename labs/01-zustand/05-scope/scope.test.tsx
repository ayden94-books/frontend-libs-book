import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { CounterProvider, createCounterStore, ScopedCounter } from './ScopedCounter'
import { beginRequest, createSessionStore, resetStore, sharedSessionStore } from './requestStores'

afterEach(() => {
  cleanup()
  resetStore(sharedSessionStore)
})

it('요청이 모듈 스토어를 공유하면 먼저 시작한 요청도 나중 사용자를 읽는다', () => {
  const finishA = beginRequest(sharedSessionStore, 'Ada')

  const finishB = beginRequest(sharedSessionStore, 'Lin')

  expect([finishA(), finishB()]).toEqual(['Lin', 'Lin'])
})

it('요청마다 스토어를 만들면 서로 엇갈려 읽어도 자기 사용자를 유지한다', () => {
  const finishA = beginRequest(createSessionStore(), 'Ada')

  const finishB = beginRequest(createSessionStore(), 'Lin')

  expect([finishA(), finishB()]).toEqual(['Ada', 'Lin'])
})

it('초기 상태로 전체 교체하면 숫자와 액션이 함께 복원된다', () => {
  const store = createCounterStore(4)
  const initial = store.getInitialState()
  store.getState().increment()

  resetStore(store)

  expect(store.getState()).toBe(initial)
  store.getState().increment()
  expect(store.getState().count).toBe(5)
})

it('두 Provider가 각자 만든 스토어를 제공하면 한쪽 버튼만 갱신된다', () => {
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

it('Provider의 초기 props가 바뀌어도 이미 만든 스토어는 사용자 상태를 유지한다', () => {
  const view = render(
    <CounterProvider initialCount={1}><ScopedCounter label="A" /></CounterProvider>,
  )
  fireEvent.click(screen.getByRole('button'))

  view.rerender(
    <CounterProvider initialCount={99}><ScopedCounter label="A" /></CounterProvider>,
  )

  expect(screen.getByRole('button').textContent).toBe('A:2')
})

it('Provider의 key를 바꾸어 새 수명을 시작하면 새 초기값으로 스토어를 만든다', () => {
  const view = render(
    <CounterProvider key="first" initialCount={1}><ScopedCounter label="A" /></CounterProvider>,
  )
  fireEvent.click(screen.getByRole('button'))

  view.rerender(
    <CounterProvider key="second" initialCount={9}><ScopedCounter label="A" /></CounterProvider>,
  )

  expect(screen.getByRole('button').textContent).toBe('A:9')
})

it('스토어의 상태를 리셋해도 직접 등록한 구독자가 자동으로 해제되지는 않는다', () => {
  const store = createCounterStore()
  const values: number[] = []
  const unsubscribe = store.subscribe((state) => values.push(state.count))
  store.setState({ count: 2 })

  resetStore(store)
  store.setState({ count: 3 })

  expect(values).toEqual([2, 0, 3])
  unsubscribe()
})
