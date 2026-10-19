import { useEffect } from 'react'
import { useQueryClient } from './QueryClientProvider'
import { useQueryErrorResetBoundary } from './QueryErrorResetBoundary'
import { getHasError } from './errorBoundaryUtils'
import { ensureSuspenseTimers, shouldSuspend } from './suspense'
import { useBaseQuery } from './useBaseQuery'
import type { ObserverOptions } from './queryObserver'

export function useSuspenseQuery<T, S = T>(options: ObserverOptions<T, S>) {
  const client = useQueryClient()
  const boundary = useQueryErrorResetBoundary()
  const adjusted = ensureSuspenseTimers({
    ...options, enabled: true, retryOnMount: boundary.isReset(),
  })
  const result = useBaseQuery(adjusted)
  useEffect(() => boundary.clearReset(), [boundary])
  const query = client.queryCache.build(adjusted)
  if (shouldSuspend(result) || (result.status === 'error' && boundary.isReset())) {
    query.setOptions(adjusted)
    throw query.fetch().catch(() => boundary.clearReset())
  }
  if (getHasError(result, boundary)) { throw result.error }
  return result
}
