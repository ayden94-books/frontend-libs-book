import { environmentManager } from './environmentManager'
import { notifyManager } from './notifyManager'
import { Subscribable } from './subscribable'
import { timeoutManager } from './timeoutManager'
import type { Query, QueryOptions, QueryState } from './query'
import type { QueryClient } from './queryClient'
import type { StaleTime } from './utils'

export type QueryResult<T> = {
  data: T | undefined
  error: unknown
  status: QueryState<T>['status']
  fetchStatus: QueryState<T>['fetchStatus']
  isPending: boolean
  isFetching: boolean
  isStale: boolean
}
export type ObserverOptions<T, S = T> = QueryOptions<T> & {
  enabled?: boolean
  staleTime?: StaleTime
  select?: (data: T) => S
  refetchOnMount?: boolean | 'always'
  refetchOnWindowFocus?: boolean | 'always'
  refetchOnReconnect?: boolean | 'always'
  retryOnMount?: boolean
  notifyOnChangeProps?: 'all' | Array<keyof QueryResult<S>>
}
export class QueryObserver<T, S = T> extends Subscribable<(result: QueryResult<S>) => void> {
  readonly query: Query<T>
  private current!: QueryResult<S>
  private tracked = new Set<keyof QueryResult<S>>()
  private selectedInput?: T
  private selectFn?: (data: T) => S
  private selected?: S
  private selectError: unknown = null
  private staleTimer?: ReturnType<typeof setTimeout>
  constructor(client: QueryClient, public options: ObserverOptions<T, S>) {
    super()
    this.query = client.queryCache.build(options)
    this.query.setOptions(options)
    this.updateResult(false)
  }
  protected override onSubscribe() {
    if (this.listeners.size === 1) {
      this.query.addObserver(this)
      if (this.shouldFetchOnMount()) { void this.refetch().catch(() => {}) }
      this.updateResult()
      this.updateStaleTimer()
    }
  }
  protected override onUnsubscribe() {
    if (!this.hasListeners()) {
      timeoutManager.clearTimeout(this.staleTimer)
      this.query.removeObserver(this)
    }
  }
  setOptions(options: ObserverOptions<T, S>) {
    const wasDisabled = this.options.enabled === false
    this.options = options
    this.query.setOptions(options)
    this.updateResult()
    this.updateStaleTimer()
    if (this.hasListeners() && wasDisabled && options.enabled !== false && this.current.isStale) {
      void this.refetch().catch(() => {})
    }
  }
  getCurrentResult = () => this.current
  getOptimisticResult(options: ObserverOptions<T, S>, isRestoring = false) {
    this.options = options
    this.updateResult(false)
    const fetchStatus = isRestoring ? 'idle'
      : !this.hasListeners() && this.shouldFetchOnMount() ? 'fetching'
      : this.current.fetchStatus
    if (fetchStatus !== this.current.fetchStatus) {
      this.current = { ...this.current, fetchStatus, isFetching: fetchStatus === 'fetching' }
    }
    return this.current
  }
  trackResult(result = this.current): QueryResult<S> {
    return new Proxy(result, {
      get: (target, key) => {
        this.tracked.add(key as keyof QueryResult<S>)
        return Reflect.get(target, key)
      },
    })
  }
  shouldFetchOnMount() {
    return this.options.enabled !== false &&
      (this.query.state.data === undefined
        ? !(this.query.state.status === 'error' && this.options.retryOnMount === false)
        : this.shouldFetchOn(this.options.refetchOnMount))
  }
  private shouldFetchOn(value: boolean | 'always' | undefined) {
    return this.options.enabled !== false && this.options.staleTime !== 'static' &&
      (value === 'always' || (value !== false && this.query.isStaleByTime(this.options.staleTime)))
  }
  shouldFetchOnWindowFocus() { return this.shouldFetchOn(this.options.refetchOnWindowFocus) }
  shouldFetchOnReconnect() { return this.shouldFetchOn(this.options.refetchOnReconnect) }
  refetch = () => {
    this.query.setOptions(this.options)
    return this.query.fetch()
  }
  onQueryUpdate() { this.updateResult(); this.updateStaleTimer() }
  updateResult(shouldNotify = true) {
    const state = this.query.state
    let data: S | undefined
    if (state.data !== undefined) {
      if (this.options.select) {
        if (state.data !== this.selectedInput || this.options.select !== this.selectFn) {
          this.selectedInput = state.data
          this.selectFn = this.options.select
          try { this.selected = this.options.select(state.data); this.selectError = null }
          catch (error) { this.selectError = error }
        }
        data = this.selected
      } else { data = state.data as S }
    } else { this.selectError = null }
    const next: QueryResult<S> = {
      data, error: this.selectError ?? state.error,
      status: this.selectError ? 'error' : state.status,
      fetchStatus: state.fetchStatus,
      isPending: !this.selectError && state.status === 'pending',
      isFetching: state.fetchStatus === 'fetching',
      isStale: this.options.enabled !== false && this.query.isStaleByTime(this.options.staleTime),
    }
    const previous = this.current
    const keys = Object.keys(next) as Array<keyof QueryResult<S>>
    if (previous && keys.every((key) => Object.is(next[key], previous[key]))) { return }
    this.current = next
    const included = this.options.notifyOnChangeProps ?? (this.tracked.size ? [...this.tracked] : 'all')
    if (shouldNotify && (!previous || keys.some((key) =>
      (included === 'all' || included.includes(key)) && !Object.is(previous[key], next[key])))) {
      notifyManager.batch(() => this.listeners.forEach((listener) => listener(next)))
    }
  }
  private updateStaleTimer() {
    timeoutManager.clearTimeout(this.staleTimer)
    const staleTime = this.options.staleTime ?? 0
    if (!this.hasListeners() || environmentManager.isServer() || this.options.enabled === false ||
      this.current.isStale || staleTime === 'static' || !Number.isFinite(staleTime)) { return }
    const remaining = Math.max(this.query.state.dataUpdatedAt + staleTime - Date.now(), 0)
    this.staleTimer = timeoutManager.setTimeout(() => this.updateResult(), remaining + 1)
  }
}
