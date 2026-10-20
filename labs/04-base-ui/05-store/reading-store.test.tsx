// 4부 5장의 주장을 실제 @base-ui/utils 0.5.0(@base-ui/react 1.9.0의 의존성)으로 확인한다.
import { act, render } from '@testing-library/react'
import { Store, ReactStore } from '@base-ui/utils/store'
import { describe, expect, it, vi } from 'vitest'
import { createStore } from 'zustand/vanilla'

describe('Store: 무엇을 변경으로 보는가', () => {
  it('setState는 같은 참조면 알리지 않고, 리스너는 이전 상태를 받지 않는다', () => {
    const initial = { open: false }
    const store = new Store(initial)
    const listener = vi.fn()
    store.subscribe(listener)

    store.setState(initial)
    expect(listener).not.toHaveBeenCalled()

    store.setState({ open: true })
    expect(listener).toHaveBeenCalledTimes(1)
    expect(listener.mock.calls[0]).toEqual([{ open: true }])
  })

  it('setState는 ===로 비교하므로, 원시값 상태에서 NaN을 다시 넣으면 매번 알린다', () => {
    const store = new Store<number>(NaN)
    const listener = vi.fn()
    store.subscribe(listener)

    store.setState(NaN)
    store.setState(NaN)

    expect(listener).toHaveBeenCalledTimes(2)
  })

  it('set과 update는 키마다 Object.is로 비교하고, 같으면 새 객체를 만들지 않는다', () => {
    const store = new Store({ open: false, count: 0 })
    const before = store.state
    const listener = vi.fn()
    store.subscribe(listener)

    store.set('open', false)
    store.update({ open: false, count: 0 })
    expect(listener).not.toHaveBeenCalled()
    expect(store.state).toBe(before)

    store.update({ count: 1 })
    expect(listener).toHaveBeenCalledTimes(1)
    expect(store.state).toEqual({ open: false, count: 1 })
    expect(store.state).not.toBe(before)
  })

  it('notifyAll은 값은 그대로 두고 참조만 바꿔 모든 리스너를 깨운다', () => {
    const store = new Store({ open: false })
    const before = store.state
    const listener = vi.fn()
    store.subscribe(listener)

    store.notifyAll()

    expect(listener).toHaveBeenCalledTimes(1)
    expect(store.state).toEqual(before)
    expect(store.state).not.toBe(before)
  })
})

describe('Store: 리스너 안에서 다시 setState할 때', () => {
  it('바깥 순회는 멈추고, 뒤의 리스너는 최신 상태로 한 번만 불린다', () => {
    const store = new Store({ count: 0 })
    const seen: number[] = []

    store.subscribe((state) => {
      if (state.count === 1) store.setState({ count: 2 })
    })
    store.subscribe((state) => {
      seen.push(state.count)
    })

    store.setState({ count: 1 })

    expect(seen).toEqual([2])
  })

  it('같은 상황에서 Zustand는 뒤의 리스너를 두 번 부른다', () => {
    const store = createStore(() => ({ count: 0 }))
    const seen: number[] = []

    store.subscribe((state) => {
      if (state.count === 1) store.setState({ count: 2 })
    })
    store.subscribe((state) => {
      seen.push(state.count)
    })

    store.setState({ count: 1 })

    expect(seen).toEqual([2, 2])
  })
})

describe('ReactStore: 컴포넌트와 연결하기', () => {
  type State = { open: boolean; count: number }
  const selectors = {
    open: (state: State) => state.open,
    count: (state: State) => state.count,
  }

  it('context에 넣은 값은 상태가 아니어서 바꿔도 리스너가 불리지 않는다', () => {
    const store = new ReactStore<State, { onOpen: (() => void) | null }, typeof selectors>(
      { open: false, count: 0 },
      { onOpen: null },
      selectors,
    )
    const listener = vi.fn()
    store.subscribe(listener)

    store.context.onOpen = () => {}

    expect(listener).not.toHaveBeenCalled()
    expect(store.select('open')).toBe(false)
  })

  it('useState(키)는 고른 값이 바뀔 때만 그 컴포넌트를 다시 렌더한다', () => {
    const store = new ReactStore<State, Record<string, never>, typeof selectors>(
      { open: false, count: 0 },
      {},
      selectors,
    )
    const renders = { open: 0, count: 0 }

    function OpenView() {
      renders.open += 1
      return <span>{String(store.useState('open'))}</span>
    }
    function CountView() {
      renders.count += 1
      return <span>{store.useState('count')}</span>
    }

    render(
      <>
        <OpenView />
        <CountView />
      </>,
    )
    expect(renders).toEqual({ open: 1, count: 1 })

    act(() => store.set('count', 1))

    expect(renders).toEqual({ open: 1, count: 2 })
  })

  it('useControlledProp은 제어 값이 있으면 렌더 뒤 레이아웃 이펙트에서 상태를 그 값으로 맞춘다', () => {
    const store = new ReactStore<State, Record<string, never>, typeof selectors>(
      { open: false, count: 0 },
      {},
      selectors,
    )

    function Root({ open }: { open: boolean | undefined }) {
      store.useControlledProp('open', open)
      return null
    }

    const view = render(<Root open={undefined} />)
    expect(store.state.open).toBe(false)

    view.rerender(<Root open={true} />)
    expect(store.state.open).toBe(true)

    act(() => store.set('open', false))
    view.rerender(<Root open={true} />)
    expect(store.state.open).toBe(false)
  })

  it('observe는 등록하자마자 현재 값으로 한 번 부르고, 이후에는 값이 바뀔 때만 부른다', () => {
    const store = new ReactStore<State, Record<string, never>, typeof selectors>(
      { open: false, count: 0 },
      {},
      selectors,
    )
    const calls: Array<[boolean, boolean]> = []

    store.observe('open', (next, previous) => calls.push([next, previous]))
    store.set('count', 1)
    store.set('open', true)

    expect(calls).toEqual([
      [false, false],
      [true, false],
    ])
  })
})
