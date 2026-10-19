import type { Query, QueryState } from './query'
import type { QueryClient } from './queryClient'
import type { QueryKey } from './utils'

export type DehydratedQuery = {
  queryKey: QueryKey
  queryHash: string
  state: QueryState<unknown>
  dehydratedAt: number
  promise?: Promise<unknown>
}
export type DehydratedState = { queries: DehydratedQuery[] }
export const defaultShouldDehydrateQuery = (query: Query) => query.state.status === 'success'
export function dehydrate(client: QueryClient, options: {
  shouldDehydrateQuery?: (query: Query) => boolean
} = {}): DehydratedState {
  const include = options.shouldDehydrateQuery ?? defaultShouldDehydrateQuery
  return {
    queries: client.queryCache.getAll().filter(include).map((query) => ({
      queryKey: query.queryKey, queryHash: query.queryHash,
      state: { ...query.state }, dehydratedAt: Date.now(),
      ...(query.state.status === 'pending' ? { promise: query.promise } : {}),
    })),
  }
}
export function hydrate(client: QueryClient, snapshot: DehydratedState) {
  snapshot.queries.forEach((entry) => {
    const existing = client.queryCache.get(entry.queryHash)
    const wasPending = existing?.state.status === 'pending'
    const wasFetching = existing?.state.fetchStatus === 'fetching'
    const query = existing ?? client.queryCache.build({ queryKey: entry.queryKey })
    if (!existing || entry.state.dataUpdatedAt > query.state.dataUpdatedAt) {
      query.setState({
        ...entry.state,
        fetchStatus: existing ? query.state.fetchStatus : 'idle',
      })
    }
    if (entry.promise && !wasPending && !wasFetching &&
      entry.dehydratedAt > query.state.dataUpdatedAt) {
      void query.fetch(entry.promise).catch(() => {})
    }
  })
}
