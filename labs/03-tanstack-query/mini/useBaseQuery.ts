import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react'
import { useQueryClient } from './QueryClientProvider'
import { useIsRestoring } from './IsRestoringProvider'
import { notifyManager } from './notifyManager'
import { QueryObserver } from './queryObserver'
import { hashKey } from './utils'
import type { ObserverOptions } from './queryObserver'

export function useBaseQuery<T, S = T>(options: ObserverOptions<T, S>) {
  const client = useQueryClient()
  const restoring = useIsRestoring()
  const hash = hashKey(options.queryKey)
  // Key-scoped observers keep this adapter small; the original reuses one observer across keys.
  const observer = useMemo(() => new QueryObserver(client, options), [client, hash])
  const result = observer.getOptimisticResult(options, restoring)
  useSyncExternalStore(
    useCallback((onStoreChange) => {
      const unsubscribe = restoring ? () => {} :
        observer.subscribe(notifyManager.batchCalls(onStoreChange))
      observer.updateResult()
      return unsubscribe
    }, [observer, restoring]),
    observer.getCurrentResult,
    observer.getCurrentResult,
  )
  useEffect(() => { observer.setOptions(options) }, [observer, options])
  return options.notifyOnChangeProps ? result : observer.trackResult(result)
}
