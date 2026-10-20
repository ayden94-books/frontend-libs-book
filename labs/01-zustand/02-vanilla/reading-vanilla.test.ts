// 2장 본문의 주장을 학습용 구현이 아니라 실제 zustand/vanilla 5.0.15로 확인한다.
import { describe, expect, it, vi } from 'vitest'
import { createStore } from 'zustand/vanilla'
import { createMutatingStore } from './mutatingStore'

describe('createStoreImpl: 클로저와 초기 상태', () => {
  it('초기화 함수 안에서 set을 호출하면 그 결과는 초기화 함수의 반환값에 덮어써진다', () => {
    const store = createStore<{ count: number }>((set) => {
      set({ count: 100 })
      return { count: 0 }
    })

    expect(store.getState()).toEqual({ count: 0 })
  })

  it('getInitialState는 초기화 함수가 반환한 바로 그 객체를 계속 돌려준다', () => {
    const initial = { count: 0 }
    const store = createStore(() => initial)

    store.setState({ count: 1 })

    expect(store.getInitialState()).toBe(initial)
    expect(store.getState()).not.toBe(initial)
  })

  it('초기화 함수 안에서 getInitialState를 부르면 아직 만들어지지 않은 const를 읽어 오류가 난다', () => {
    expect(() =>
      createStore((_set, _get, api) => {
        api.getInitialState()
        return { count: 0 }
      }),
    ).toThrow(ReferenceError)
  })
})

describe('setState: 무엇을 변경으로 보는가', () => {
  it('같은 참조를 넣으면 알리지 않고, 같은 값의 새 객체를 넣으면 알린다', () => {
    const store = createStore(() => ({ count: 0 }))
    const listener = vi.fn()
    store.subscribe(listener)

    store.setState(store.getState())
    expect(listener).not.toHaveBeenCalled()

    store.setState({ count: 0 })
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('Object.is를 쓰므로 NaN은 같은 값이고, 0과 -0은 다른 값이다', () => {
    const store = createStore<number>(() => 0)
    const listener = vi.fn()
    store.subscribe(listener)

    store.setState(-0)
    expect(listener).toHaveBeenCalledTimes(1)

    const nanStore = createStore<number>(() => NaN)
    const nanListener = vi.fn()
    nanStore.subscribe(nanListener)
    nanStore.setState(NaN)
    expect(nanListener).not.toHaveBeenCalled()
  })

  it('얕은 병합이므로 중첩 객체는 통째로 바뀐다', () => {
    const store = createStore<{ profile: { name: string; role?: string }; count: number }>(() => ({
      profile: { name: 'Ada', role: 'reader' },
      count: 0,
    }))

    store.setState({ profile: { name: 'Lin' } })

    expect(store.getState()).toEqual({ profile: { name: 'Lin' }, count: 0 })
  })

  it('원시값과 null은 replace를 주지 않아도 상태를 통째로 바꾼다', () => {
    const counter = createStore<number>(() => 1)
    counter.setState((n) => n + 1)
    expect(counter.getState()).toBe(2)

    const nullable = createStore<{ a: number } | null>(() => ({ a: 1 }))
    nullable.setState(null)
    expect(nullable.getState()).toBeNull()
  })

  it('객체 상태에 replace: false로 원시값을 넣으면 원시값이 아니라 이전 상태의 복사본이 남는다', () => {
    const store = createStore<unknown>(() => ({ a: 1 }))
    const before = store.getState()

    store.setState(5, false)

    expect(store.getState()).toEqual({ a: 1 })
    expect(store.getState()).not.toBe(before)
  })

  it('함수를 넣으면 갱신 함수로 실행하므로, 함수 자체를 상태로 저장할 수 없다', () => {
    const store = createStore<unknown>(() => () => 'first')

    store.setState(() => 'second')

    expect(store.getState()).toBe('second')
  })
})

describe('알림: Set과 동기 순회', () => {
  it('같은 리스너를 두 번 구독해도 한 번만 등록되고, 해제 함수는 실제로 boolean을 돌려준다', () => {
    const store = createStore(() => ({ count: 0 }))
    const listener = vi.fn()
    const unsubscribe = store.subscribe(listener)
    store.subscribe(listener)

    store.setState({ count: 1 })
    expect(listener).toHaveBeenCalledTimes(1)

    expect(unsubscribe() as unknown).toBe(true)
    expect(unsubscribe() as unknown).toBe(false)
  })

  it('알림 도중 추가된 리스너는 같은 알림에서 호출되고, 아직 차례가 오지 않은 채 해제된 리스너는 호출되지 않는다', () => {
    const store = createStore(() => ({ count: 0 }))
    const late = vi.fn()
    const removed = vi.fn()
    let unsubscribeRemoved = () => {}

    store.subscribe(() => {
      store.subscribe(late)
      unsubscribeRemoved()
    })
    unsubscribeRemoved = store.subscribe(removed)

    store.setState({ count: 1 })

    expect(late).toHaveBeenCalledTimes(1)
    expect(removed).not.toHaveBeenCalled()
  })

  it('리스너 안에서 다시 setState하면, 뒤의 리스너는 최신 state와 바깥 호출의 previousState를 함께 받는다', () => {
    const store = createStore(() => ({ count: 0 }))
    const calls: Array<[number, number]> = []

    store.subscribe((state) => {
      if (state.count === 1) store.setState({ count: 2 })
    })
    store.subscribe((state, previous) => {
      calls.push([state.count, previous.count])
    })

    store.setState({ count: 1 })

    expect(calls).toEqual([
      [2, 1],
      [2, 0],
    ])
  })
})

describe('비교용: 상태를 제자리에서 바꾸는 저장소', () => {
  it('이전 상태와 다음 상태가 같은 객체가 되어 무엇이 바뀌었는지 비교할 수 없다', () => {
    const store = createMutatingStore({ count: 0 })
    const pairs: Array<[unknown, unknown]> = []
    store.subscribe((state, previous) => pairs.push([state, previous]))

    store.setState({ count: 1 })

    const [state, previous] = pairs[0]
    expect(state).toBe(previous)
    expect(Object.is(state, previous)).toBe(true)
  })
})
