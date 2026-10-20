import { act, cleanup, render, renderHook, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { create } from 'zustand'
import { shallow } from 'zustand/vanilla/shallow'
import { useShallow } from 'zustand/react/shallow'

afterEach(() => { cleanup(); vi.restoreAllMocks() })

it('useShallow로 묶은 필드가 그대로면 다른 필드의 갱신은 렌더를 늘리지 않는다', () => {
  const useCounter = create(() => ({ count: 0, label: 'a', noise: 0 }))
  let renders = 0
  function Counter() {
    const selected = useCounter(useShallow((state) => ({
      count: state.count, label: state.label,
    })))
    renders += 1
    return <output>{selected.label}:{selected.count}</output>
  }
  render(<Counter />)

  act(() => useCounter.setState({ noise: 1 }))

  expect(renders).toBe(1)
  act(() => useCounter.setState({ count: 1 }))
  expect(renders).toBe(2)
  expect(screen.getByText('a:1')).toBeDefined()
})

it('useShallow는 같은 내용을 새로 계산해도 이전 결과 참조를 돌려준다', () => {
  const selector = vi.fn((state: { count: number }) => ({ count: state.count }))
  const { result } = renderHook(() => useShallow(selector))
  const state = { count: 1 }

  const first = result.current(state)
  const second = result.current(state)

  expect(second).toBe(first)
  expect(selector).toHaveBeenCalledTimes(2)
})

it('useShallow는 바뀐 props를 읽는 최신 셀렉터를 사용한다', () => {
  const { result, rerender } = renderHook(
    ({ suffix }) => useShallow((state: { name: string }) => [state.name, suffix]),
    { initialProps: { suffix: 'a' } },
  )
  expect(result.current({ name: 'Ada' })).toEqual(['Ada', 'a'])

  rerender({ suffix: 'b' })

  expect(result.current({ name: 'Ada' })).toEqual(['Ada', 'b'])
})

it('같은 상태에서 매번 새 객체를 반환하는 셀렉터는 반복 갱신 오류를 일으킨다', () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  const useCounter = create(() => ({ count: 0 }))
  function Counter() {
    const selected = useCounter((state) => ({ count: state.count }))
    return <span>{selected.count}</span>
  }

  expect(() => render(<Counter />)).toThrow(/Maximum update depth/)

  expect(error).toHaveBeenCalled()
})

it('shallow는 Map과 Set의 삽입 순서보다 키와 값을 비교한다', () => {
  expect(shallow(new Map([['a', 1], ['b', 2]]), new Map([['b', 2], ['a', 1]]))).toBe(true)
  expect(shallow(new Set([1, 2]), new Set([2, 1]))).toBe(true)
})

it('shallow는 배열 순서와 중첩 객체 참조의 차이를 구별한다', () => {
  expect(shallow([1, 2], [2, 1])).toBe(false)
  expect(shallow({ nested: { count: 1 } }, { nested: { count: 1 } })).toBe(false)
})

it('entries 없는 iterable은 순서와 종료 지점이 같아야 같다', () => {
  function iterable(values: number[]) {
    return { *[Symbol.iterator]() { yield* values } }
  }

  expect(shallow(iterable([1, 2]), iterable([1, 2]))).toBe(true)
  expect(shallow(iterable([1, 2]), iterable([2, 1]))).toBe(false)
  expect(shallow(iterable([1]), iterable([1, 2]))).toBe(false)
})

it('shallow는 보이는 속성이 같아도 프로토타입이 다르면 다르게 본다', () => {
  class Point { constructor(public x: number) {} }

  expect(shallow<unknown>(new Point(1), { x: 1 })).toBe(false)
})

it('shallow의 일반 객체 비교는 Date 내부 값과 symbol 키를 읽지 않는다', () => {
  const key = Symbol('value')

  expect(shallow(new Date(0), new Date(1))).toBe(true)
  expect(shallow({ [key]: 1 }, { [key]: 2 })).toBe(true)
})

it('shallow는 undefined 값이 같아도 서로 다른 키를 같다고 하지 않는다', () => {
  expect(shallow({ a: undefined }, { b: undefined })).toBe(false)
  expect(shallow({ a: NaN }, { a: NaN })).toBe(true)
})

it('shallow의 entries 변환은 중복 키의 마지막 값만 비교한다', () => {
  const first = new URLSearchParams('a=1&a=2')
  const second = new URLSearchParams('a=2')

  expect(shallow(first, second)).toBe(true)
})
