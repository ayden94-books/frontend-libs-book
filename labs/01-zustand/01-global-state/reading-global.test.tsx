import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { create } from 'zustand'
import { createStore } from 'zustand/vanilla'

afterEach(cleanup)

it('같은 초기화 함수로 두 번 만들면 상태와 구독자가 분리된다', () => {
  const initialize = () => ({ count: 0 })
  const first = createStore(initialize)
  const second = createStore(initialize)
  const listener = vi.fn()
  second.subscribe(listener)

  first.setState({ count: 1 })

  expect(first.getState().count).toBe(1)
  expect(second.getState().count).toBe(0)
  expect(listener).not.toHaveBeenCalled()
})

it('같은 API를 다른 이름으로 참조하면 하나의 상태를 읽는다', () => {
  const store = createStore(() => ({ count: 0 }))
  const importedElsewhere = store

  importedElsewhere.setState({ count: 3 })

  expect(store.getState().count).toBe(3)
  expect(importedElsewhere.getState()).toBe(store.getState())
})

it('같은 바운드 훅을 두 컴포넌트에서 쓰면 외부 갱신을 함께 읽는다', () => {
  const useCounter = create(() => ({ count: 0 }))
  function Counter({ name }: { name: string }) {
    return <output>{name}:{useCounter((state) => state.count)}</output>
  }
  render(<><Counter name="A" /><Counter name="B" /></>)

  act(() => useCounter.setState({ count: 2 }))

  expect(screen.getByText('A:2')).toBeDefined()
  expect(screen.getByText('B:2')).toBeDefined()
})

it('생성 호출을 나누어도 직접 재사용한 초기 객체까지 복제되지는 않는다', () => {
  const initial = { profile: { name: 'Ada' } }
  const first = createStore(() => initial)
  const second = createStore(() => initial)

  first.setState({ profile: { name: 'Lin' } })

  expect(first.getInitialState()).toBe(second.getInitialState())
  expect(first.getState().profile.name).toBe('Lin')
  expect(second.getState().profile.name).toBe('Ada')
})

it('getState로 한 번 읽어 둔 값은 후속 상태를 자동으로 따라가지 않는다', () => {
  const store = createStore(() => ({ count: 0 }))
  const snapshot = store.getState()

  store.setState({ count: 5 })

  expect(snapshot.count).toBe(0)
  expect(store.getState().count).toBe(5)
})
