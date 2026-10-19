import { Query } from './query'
import { Subscribable } from './subscribable'
import { hashKey, matchQuery } from './utils'
import type { QueryOptions } from './query'
import type { QueryFilters } from './utils'

export class QueryCache extends Subscribable<(query: Query) => void> {
  private queries = new Map<string, Query>()
  build<T>(options: QueryOptions<T>): Query<T> {
    const hash = hashKey(options.queryKey)
    const existing = this.get<T>(hash)
    if (existing) { return existing }
    const query = new Query(options, () => this.remove(query), () => {
      this.listeners.forEach((listener) => listener(query))
    })
    this.queries.set(hash, query)
    return query
  }
  get<T = unknown>(hash: string): Query<T> | undefined {
    return this.queries.get(hash) as Query<T> | undefined
  }
  getAll() { return [...this.queries.values()] }
  findAll(filters: QueryFilters = {}) {
    return this.getAll().filter((query) => matchQuery(filters, query))
  }
  remove(query: Query) {
    if (this.queries.get(query.queryHash) === query) {
      query.destroy()
      this.queries.delete(query.queryHash)
    }
  }
  clear() { this.getAll().forEach((query) => this.remove(query)) }
}
