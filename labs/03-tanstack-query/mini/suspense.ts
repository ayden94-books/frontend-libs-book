import type { ObserverOptions, QueryResult } from './queryObserver'

export function ensureSuspenseTimers<T, S>(options: ObserverOptions<T, S>): ObserverOptions<T, S> {
  return {
    ...options,
    staleTime: options.staleTime === 'static' ? 'static' : Math.max(options.staleTime ?? 1000, 1000),
    gcTime: options.gcTime === undefined ? undefined : Math.max(options.gcTime, 1000),
  }
}
export function shouldSuspend<T>(result: QueryResult<T>) { return result.isPending }
