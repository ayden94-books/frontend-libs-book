export type QueryKey = readonly unknown[]
export type StaleTime = number | 'static'

export function hashKey(key: QueryKey): string {
  return JSON.stringify(key, (_, value: unknown) => {
    if (value !== null && typeof value === 'object' &&
      (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)) {
      const record = value as Record<string, unknown>
      return Object.fromEntries(Object.keys(record).sort().map((key) => [key, record[key]]))
    }
    return value
  })
}

export function partialMatchKey(actual: unknown, filter: unknown): boolean {
  if (actual === filter) { return true }
  if (typeof actual !== typeof filter || !actual || !filter) { return false }
  if (typeof actual !== 'object' || typeof filter !== 'object') { return false }
  if (Array.isArray(actual) && Array.isArray(filter)) {
    return filter.length <= actual.length &&
      filter.every((value, index) => partialMatchKey(actual[index], value))
  }
  const a = actual as Record<string, unknown>
  const b = filter as Record<string, unknown>
  return Object.keys(b).every((key) => partialMatchKey(a[key], b[key]))
}

export type MatchableQuery = {
  queryKey: QueryKey
  queryHash: string
  state: { fetchStatus: string }
  isActive(): boolean
  isStale(): boolean
}
export type QueryFilters = {
  queryKey?: QueryKey
  exact?: boolean
  type?: 'all' | 'active' | 'inactive'
  stale?: boolean
  fetchStatus?: 'idle' | 'fetching' | 'paused'
  predicate?: (query: MatchableQuery) => boolean
}
export function matchQuery(filters: QueryFilters, query: MatchableQuery): boolean {
  if (filters.queryKey && !(filters.exact
    ? hashKey(filters.queryKey) === query.queryHash
    : partialMatchKey(query.queryKey, filters.queryKey))) { return false }
  if (filters.type === 'active' && !query.isActive()) { return false }
  if (filters.type === 'inactive' && query.isActive()) { return false }
  if (filters.stale !== undefined && filters.stale !== query.isStale()) { return false }
  if (filters.fetchStatus && filters.fetchStatus !== query.state.fetchStatus) { return false }
  return filters.predicate?.(query) ?? true
}
