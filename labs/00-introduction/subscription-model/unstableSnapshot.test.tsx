import { cleanup, render } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { createSubscribable } from './createSubscribable'
import type { Subscribable } from './createSubscribable'
import { useSubscribable } from './useSubscribable'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

it('useSubscribable: 매번 새 객체를 읽으면 실제 React가 반복 갱신 오류를 낸다', () => {
  const store = createSubscribable({ count: 0 })
  const unstable: Subscribable<{ count: number }> = {
    ...store,
    getSnapshot: () => ({ ...store.getSnapshot() }),
  }
  const diagnostic = vi.spyOn(console, 'error').mockImplementation(() => {})
  function UnstableCounter() {
    const snapshot = useSubscribable(unstable)
    return <output>{snapshot.count}</output>
  }

  expect(() => render(<UnstableCounter />)).toThrow(/Maximum update depth exceeded/)

  expect(diagnostic).toHaveBeenCalled()
})
