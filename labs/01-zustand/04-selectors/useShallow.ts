import { useRef } from 'react'
import { shallow } from 'zustand/vanilla/shallow'

export function useShallow<T, U>(selector: (state: T) => U): (state: T) => U {
  const previous = useRef<U>(undefined)
  return (state) => {
    const next = selector(state)
    if (shallow(previous.current, next)) {
      return previous.current as U
    }
    previous.current = next
    return next
  }
}

export function shallowRecord(
  left: Record<string, unknown>,
  right: Record<string, unknown>,
): boolean {
  if (Object.is(left, right)) {
    return true
  }
  const keys = Object.keys(left)
  return keys.length === Object.keys(right).length
    && keys.every((key) => Object.hasOwn(right, key) && Object.is(left[key], right[key]))
}
