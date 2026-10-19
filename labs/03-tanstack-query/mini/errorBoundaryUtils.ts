import type { createResetBoundary } from './QueryErrorResetBoundary'
import type { QueryResult } from './queryObserver'

export function getHasError<T>(result: QueryResult<T>, boundary: ReturnType<typeof createResetBoundary>) {
  return result.status === 'error' && !result.isFetching &&
    result.data === undefined && !boundary.isReset()
}
