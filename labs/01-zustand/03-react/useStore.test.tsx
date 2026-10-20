import { act, cleanup, render, screen } from '@testing-library/react'
import { renderToString } from 'react-dom/server'
import { afterEach, expect, it } from 'vitest'
import { create, useStore } from 'zustand'
import { createStore } from 'zustand/vanilla'

afterEach(cleanup)

it('외부 setState로 count를 바꾸면 count 소비자만 다시 렌더된다', () => {
  const useCounter = create(() => ({ count: 0, text: 'fixed' }))
  let countRenders = 0
  let textRenders = 0
  function Count() {
    const count = useCounter((state) => state.count)
    countRenders += 1
    return <output>count:{count}</output>
  }
  function Text() {
    const text = useCounter((state) => state.text)
    textRenders += 1
    return <output>{text}</output>
  }
  render(<><Count /><Text /></>)

  act(() => useCounter.setState({ count: 1 }))

  expect(screen.getByText('count:1')).toBeDefined()
  expect([countRenders, textRenders]).toEqual([2, 1])
})

it('서버 렌더는 현재 상태가 바뀌어도 getInitialState의 값을 읽는다', () => {
  const useCounter = create(() => ({ count: 0 }))
  useCounter.setState({ count: 7 })
  function Count() {
    return <span>{useCounter((state) => state.count)}</span>
  }

  const html = renderToString(<Count />)

  expect(html).toBe('<span>0</span>')
  expect(useCounter.getState().count).toBe(7)
})

it('셀렉터를 생략한 바운드 훅은 전체 상태를 반환한다', () => {
  const useCounter = create<{ count: number }>()(() => ({ count: 3 }))
  function Count() {
    return <span>{useCounter().count}</span>
  }

  render(<Count />)

  expect(screen.getByText('3')).toBeDefined()
  expect(typeof useCounter.subscribe).toBe('function')
})

it('props를 읽는 셀렉터가 바뀌면 같은 스토어에서 새 필드를 읽는다', () => {
  const store = createStore(() => ({ first: 'Ada', second: 'Lin' }))
  function Name({ field }: { field: 'first' | 'second' }) {
    return <span>{useStore(store, (state) => state[field])}</span>
  }
  const view = render(<Name field="first" />)

  view.rerender(<Name field="second" />)

  expect(screen.getByText('Lin')).toBeDefined()
})

it('컴포넌트를 언마운트하면 해당 스토어의 구독이 해제된다', () => {
  const store = createStore(() => ({ count: 0 }))
  const subscribe = store.subscribe
  let active = 0
  store.subscribe = (listener) => {
    active += 1
    const unsubscribe = subscribe(listener)
    return () => { active -= 1; unsubscribe() }
  }
  function Count() {
    return <span>{useStore(store, (state) => state.count)}</span>
  }
  const view = render(<Count />)
  expect(active).toBe(1)

  view.unmount()

  expect(active).toBe(0)
})

it('useStore에 다른 API를 전달하면 새 스토어를 읽고 옛 스토어 갱신은 받지 않는다', () => {
  const first = createStore(() => ({ count: 1 }))
  const second = createStore(() => ({ count: 2 }))
  function Count({ store }: { store: typeof first }) {
    return <output>{useStore(store, (state) => state.count)}</output>
  }
  const view = render(<Count store={first} />)

  view.rerender(<Count store={second} />)
  act(() => first.setState({ count: 9 }))

  expect(screen.getByText('2')).toBeDefined()
  act(() => second.setState({ count: 3 }))
  expect(screen.getByText('3')).toBeDefined()
})
