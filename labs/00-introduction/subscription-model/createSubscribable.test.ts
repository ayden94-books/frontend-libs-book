import { describe, expect, it, vi } from 'vitest'
import { createStore } from 'zustand/vanilla'
import { createSubscribable } from './createSubscribable'

describe('createSubscribable', () => {
  it('getSnapshot: 쓰기가 없으면 같은 객체 참조를 반환한다', () => {
    const initialSnapshot = { count: 0 }
    const store = createSubscribable(initialSnapshot)

    const snapshot = store.getSnapshot()

    expect(snapshot).toBe(initialSnapshot)
    expect(store.getSnapshot()).toBe(snapshot)
  })

  it('set: 새 값을 저장한 뒤 모든 구독자에게 동기적으로 알린다', () => {
    const store = createSubscribable(0)
    const first = vi.fn(() => store.getSnapshot())
    const second = vi.fn(() => store.getSnapshot())
    store.subscribe(first)
    store.subscribe(second)

    store.set(1)

    expect(first).toHaveReturnedWith(1)
    expect(second).toHaveReturnedWith(1)
  })

  it('subscribe: 등록만 하면 초기 알림을 보내지 않는다', () => {
    const store = createSubscribable(0)
    const listener = vi.fn()

    store.subscribe(listener)

    expect(listener).not.toHaveBeenCalled()
  })

  it('set: 같은 객체를 다시 쓰면 알리지 않는다', () => {
    const initialSnapshot = { count: 0 }
    const store = createSubscribable(initialSnapshot)
    const listener = vi.fn()
    store.subscribe(listener)

    store.set(initialSnapshot)

    expect(listener).not.toHaveBeenCalled()
  })

  it('set: 내용이 같아도 다른 객체를 쓰면 알린다', () => {
    const store = createSubscribable({ count: 0 })
    const listener = vi.fn()
    store.subscribe(listener)

    store.set({ count: 0 })

    expect(listener).toHaveBeenCalledTimes(1)
  })

  it.each([
    { initial: NaN, next: NaN, calls: 0 },
    { initial: 0, next: -0, calls: 1 },
  ])('set: $initial에서 $next로 바꾸면 Object.is 기준으로 $calls번 알린다', ({
    initial,
    next,
    calls,
  }) => {
    const store = createSubscribable(initial)
    const listener = vi.fn()
    store.subscribe(listener)

    store.set(next)

    expect(listener).toHaveBeenCalledTimes(calls)
  })

  it('unsubscribe: 두 번 해제해도 다른 구독자는 유지한다', () => {
    const store = createSubscribable(0)
    const removed = vi.fn()
    const retained = vi.fn()
    const unsubscribe = store.subscribe(removed)
    store.subscribe(retained)
    unsubscribe()
    unsubscribe()

    store.set(1)

    expect(removed).not.toHaveBeenCalled()
    expect(retained).toHaveBeenCalledTimes(1)
  })

  it('subscribe: 같은 콜백의 중복 등록을 하나로 취급한다', () => {
    const store = createSubscribable(0)
    const listener = vi.fn()
    store.subscribe(listener)
    const unsubscribe = store.subscribe(listener)

    store.set(1)
    unsubscribe()
    store.set(2)

    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('set: 알림 중 새로 등록한 구독자는 다음 변경부터 받는다', () => {
    const store = createSubscribable(0)
    const received: number[] = []
    const lateListener = () => received.push(store.getSnapshot())
    store.subscribe(() => store.subscribe(lateListener))

    store.set(1)
    store.set(2)

    expect(received).toEqual([2])
  })

  it('set: 앞선 구독자가 해제한 뒤쪽 구독자는 이번 알림도 받지 않는다', () => {
    const store = createSubscribable(0)
    const removed = vi.fn()
    store.subscribe(() => unsubscribe())
    const unsubscribe = store.subscribe(removed)

    store.set(1)

    expect(removed).not.toHaveBeenCalled()
  })

  it('set: 알림 중 자기 자신을 해제하고 재등록해도 한 번만 호출한다', () => {
    const store = createSubscribable(0)
    let hasResubscribed = false
    const listener = vi.fn(() => {
      if (!hasResubscribed) {
        hasResubscribed = true
        unsubscribe()
        store.subscribe(listener)
      }
    })
    const unsubscribe = store.subscribe(listener)

    store.set(1)

    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('getServerSnapshot: 현재 값이 바뀌어도 생성 시점의 값을 유지한다', () => {
    const initialSnapshot = { count: 0 }
    const store = createSubscribable(initialSnapshot)

    store.set({ count: 1 })

    expect(store.getServerSnapshot()).toBe(initialSnapshot)
    expect(store.getSnapshot()).toEqual({ count: 1 })
  })

  it('set: 숫자 교체와 해제의 관찰 기록이 실제 Zustand와 같다', () => {
    const local = createSubscribable(0)
    const original = createStore(() => 0)
    const localValues: number[] = []
    const originalValues: number[] = []
    const stopLocal = local.subscribe(() => localValues.push(local.getSnapshot()))
    const stopOriginal = original.subscribe(() => {
      originalValues.push(original.getState())
    })

    for (const next of [0, 1, 1, 2, NaN, NaN, 0, -0]) {
      local.set(next)
      original.setState(next)
    }
    stopLocal()
    stopOriginal()
    local.set(3)
    original.setState(3)

    expect(localValues).toEqual([1, 2, NaN, 0, -0])
    expect(localValues).toEqual(originalValues)
  })
})
