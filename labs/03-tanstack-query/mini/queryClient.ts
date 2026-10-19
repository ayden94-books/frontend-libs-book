import { focusManager } from './focusManager'
import { onlineManager } from './onlineManager'
import { notifyManager } from './notifyManager'
import { QueryCache } from './queryCache'
import { MutationCache } from './mutationCache'
import { hashKey } from './utils'
import type { QueryOptions } from './query'
import type { QueryFilters, QueryKey, StaleTime } from './utils'

export class QueryClient {
  readonly queryCache = new QueryCache()
  readonly mutationCache: MutationCache
  private mounts = 0
  private unsubscribeFocus?: () => void
  private unsubscribeOnline?: () => void
  constructor(mutationCache = new MutationCache()) { this.mutationCache = mutationCache }
  mount() {
    if (++this.mounts !== 1) { return }
    this.unsubscribeFocus = focusManager.subscribe((focused) => {
      if (focused) { this.queryCache.getAll().forEach((query) => query.onFocus()) }
    })
    this.unsubscribeOnline = onlineManager.subscribe((online) => {
      if (online) { this.queryCache.getAll().forEach((query) => query.onOnline()) }
    })
  }
  unmount() {
    if (--this.mounts !== 0) { return }
    this.unsubscribeFocus?.()
    this.unsubscribeOnline?.()
  }
  fetchQuery<T>(options: QueryOptions<T> & { staleTime?: StaleTime }) {
    const query = this.queryCache.build(options)
    query.setOptions({ ...options, retry: options.retry ?? false })
    return query.isStaleByTime(options.staleTime)
      ? query.fetch()
      : Promise.resolve(query.state.data as T)
  }
  getQueryData<T>(key: QueryKey) { return this.queryCache.get<T>(hashKey(key))?.state.data }
  setQueryData<T>(key: QueryKey, updater: T | ((previous: T | undefined) => T | undefined), updatedAt?: number) {
    const previous = this.getQueryData<T>(key)
    const data = typeof updater === 'function'
      ? (updater as (value: T | undefined) => T | undefined)(previous)
      : updater
    if (data === undefined) { return }
    return this.queryCache.build<T>({ queryKey: key }).setData(data, updatedAt)
  }
  async cancelQueries(filters: QueryFilters = {}) {
    await Promise.all(this.queryCache.findAll(filters).map((query) => query.cancel()))
  }
  async invalidateQueries(filters: QueryFilters & { refetchType?: 'active' | 'all' | 'none' } = {}) {
    const queries = this.queryCache.findAll(filters)
    notifyManager.batch(() => queries.forEach((query) => query.invalidate()))
    if (filters.refetchType === 'none') { return }
    await Promise.all(queries.filter((query) => {
      const observers = [...query.observers]
      const disabled = observers.length > 0 && !query.isActive()
      const isStatic = observers.some((observer) => observer.options.staleTime === 'static')
      return !disabled && !isStatic && (filters.refetchType === 'all' || query.isActive())
    }).map((query) => query.fetch().catch(() => {})))
  }
  clear() { this.queryCache.clear(); this.mutationCache.clear() }
}
