import { act, cleanup, render, renderHook, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { create } from 'zustand'
import { shallow } from 'zustand/vanilla/shallow'
import { useShallow as realUseShallow } from 'zustand/react/shallow'
import { shallowRecord, useShallow } from './useShallow'

afterEach(cleanup)

describe.each([['learning', useShallow], ['zustand', realUseShallow]] as const)(
  '%s stable selector', (_label, stabilize) => {
    it('useShallow: unrelated field changes -> render count stays stable', () => {
      const useCounter = create(() => ({ count: 0, label: 'a', noise: 0 }))
      let renders = 0
      function Counter() {
        const selected = useCounter(stabilize((state) => ({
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

    it('useShallow: repeated reads of one snapshot -> output identity stays stable', () => {
      const { result } = renderHook(() => stabilize((state: { count: number }) => ({
        count: state.count,
      })))
      const state = { count: 1 }

      const first = result.current(state)
      const second = result.current(state)

      expect(second).toBe(first)
    })

    it('useShallow: closure input changes -> new output uses the current closure', () => {
      const { result, rerender } = renderHook(
        ({ suffix }) => stabilize((state: { name: string }) => [state.name, suffix]),
        { initialProps: { suffix: 'a' } },
      )
      expect(result.current({ name: 'Ada' })).toEqual(['Ada', 'a'])

      rerender({ suffix: 'b' })

      expect(result.current({ name: 'Ada' })).toEqual(['Ada', 'b'])
    })
  },
)

it('raw object selector: same state read twice -> snapshot identity changes', () => {
  const state = { count: 0 }
  const select = (value: typeof state) => ({ count: value.count })

  const first = select(state)
  const second = select(state)

  expect(Object.is(first, second)).toBe(false)
  expect(shallow(first, second)).toBe(true)
})

it.each([
  [{ a: 1 }, { a: 1 }],
  [{ a: undefined }, { b: undefined }],
  [{ a: { count: 1 } }, { a: { count: 1 } }],
  [{ a: NaN }, { a: NaN }],
] as Array<[Record<string, unknown>, Record<string, unknown>]>)(
  'shallowRecord: plain record inputs %j and %j -> agrees with the original',
  (left, right) => {
    expect(shallowRecord(left, right)).toBe(shallow(left, right))
  },
)

it('shallow: Map and Set insertion order changes -> entries remain equal', () => {
  expect(shallow(new Map([['a', 1], ['b', 2]]), new Map([['b', 2], ['a', 1]]))).toBe(true)
  expect(shallow(new Set([1, 2]), new Set([2, 1]))).toBe(true)
})

it('shallow: array order and nested references differ -> comparison rejects both', () => {
  expect(shallow([1, 2], [2, 1])).toBe(false)
  expect(shallow({ nested: { count: 1 } }, { nested: { count: 1 } })).toBe(false)
})

it('shallow: entryless iterables -> sequence and length determine equality', () => {
  function iterable(values: number[]) {
    return { *[Symbol.iterator]() { yield* values } }
  }

  expect(shallow(iterable([1, 2]), iterable([1, 2]))).toBe(true)
  expect(shallow(iterable([1, 2]), iterable([2, 1]))).toBe(false)
  expect(shallow(iterable([1]), iterable([1, 2]))).toBe(false)
})

it('shallow: differing prototypes -> comparison rejects matching visible entries', () => {
  class Point { constructor(public x: number) {} }

  expect(shallow<unknown>(new Point(1), { x: 1 })).toBe(false)
})

it('shallow: Date values -> internal timestamp is outside the comparison contract', () => {
  expect(shallow(new Date(0), new Date(1))).toBe(true)
})
