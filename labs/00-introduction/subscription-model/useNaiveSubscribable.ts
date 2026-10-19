import { useEffect, useState } from 'react'
import type { Subscribable } from './createSubscribable'

export function useNaiveSubscribable<T>(store: Subscribable<T>): T {
  const [snapshot, setSnapshot] = useState(() => store.getSnapshot())

  useEffect(() => {
    return store.subscribe(() => {
      setSnapshot(() => store.getSnapshot())
    })
  }, [store])

  return snapshot
}
