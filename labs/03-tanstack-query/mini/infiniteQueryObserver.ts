import { infiniteQueryBehavior, getNextPageParam } from './infiniteQueryBehavior'
import { QueryObserver } from './queryObserver'
import { hashKey } from './utils'
import type { InfiniteData, PageOptions } from './infiniteQueryBehavior'
import type { QueryClient } from './queryClient'
import type { QueryOptions } from './query'

export class InfiniteQueryObserver<T, P> {
  readonly observer: QueryObserver<InfiniteData<T, P>>
  constructor(
    client: QueryClient,
    private options: Omit<QueryOptions<InfiniteData<T, P>>, 'queryFn'> & PageOptions<T, P>,
  ) {
    this.observer = new QueryObserver(client, {
      ...options,
      queryFn: ({ signal }) => infiniteQueryBehavior(
        options,
        client.queryCache.get<InfiniteData<T, P>>(hashKey(options.queryKey))?.state.data,
        'refetch',
      )({ signal }),
    })
  }
  subscribe = (listener: () => void) => this.observer.subscribe(listener)
  getCurrentResult() {
    const result = this.observer.getCurrentResult()
    return {
      ...result,
      hasNextPage: result.data !== undefined && getNextPageParam(this.options, result.data) != null,
    }
  }
  fetchNextPage() { return this.fetch('next') }
  refetch() { return this.fetch('refetch') }
  private fetch(direction: 'next' | 'refetch') {
    const query = this.observer.query
    if (query.promise) { return query.promise }
    query.setOptions({
      ...this.options,
      queryFn: infiniteQueryBehavior(this.options, query.state.data, direction),
    })
    return query.fetch().then((data) => {
      this.observer.updateResult()
      return data
    }).finally(() => {
      query.setOptions(this.observer.options)
    })
  }
}
