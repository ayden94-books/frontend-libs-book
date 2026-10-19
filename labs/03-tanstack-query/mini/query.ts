import { notifyManager } from './notifyManager'
import { onlineManager } from './onlineManager'
import { Removable } from './removable'
import { CancelledError, createRetryer } from './retryer'
import { hashKey } from './utils'
import type { RetryOptions } from './retryer'
import type { QueryKey, StaleTime } from './utils'

export type QueryState<T> = {
  data: T | undefined
  error: unknown
  status: 'pending' | 'success' | 'error'
  fetchStatus: 'idle' | 'fetching' | 'paused'
  dataUpdatedAt: number
  isInvalidated: boolean
  failureCount: number
}
export type QueryOptions<T> = RetryOptions & {
  queryKey: QueryKey
  queryFn?: (context: { queryKey: QueryKey; signal: AbortSignal }) => T | Promise<T>
  initialData?: T
  gcTime?: number
}
export type QueryObserverPort = {
  options: { enabled?: boolean; staleTime?: StaleTime }
  onQueryUpdate(): void
  getCurrentResult(): { isStale: boolean }
  shouldFetchOnWindowFocus(): boolean
  shouldFetchOnReconnect(): boolean
  refetch(): Promise<unknown>
}
type Action<T> =
  | { type: 'fetch' }
  | { type: 'success'; data: T; updatedAt: number; manual: boolean }
  | { type: 'error'; error: unknown }
  | { type: 'failed'; count: number }
  | { type: 'pause' | 'continue' | 'invalidate' }
  | { type: 'setState'; state: Partial<QueryState<T>> }

export function queryReducer<T>(state: QueryState<T>, action: Action<T>): QueryState<T> {
  switch (action.type) {
    case 'fetch': return {
      ...state, failureCount: 0,
      fetchStatus: onlineManager.isOnline() ? 'fetching' : 'paused',
      ...(state.data === undefined ? { status: 'pending', error: null } as const : {}),
    }
    case 'success': return {
      ...state, data: action.data, dataUpdatedAt: action.updatedAt,
      error: null, status: 'success', isInvalidated: false,
      ...(!action.manual ? { fetchStatus: 'idle', failureCount: 0 } as const : {}),
    }
    case 'error': return {
      ...state, error: action.error, status: 'error', fetchStatus: 'idle',
      isInvalidated: true, failureCount: state.failureCount + 1,
    }
    case 'failed': return { ...state, failureCount: action.count }
    case 'pause': return { ...state, fetchStatus: 'paused' }
    case 'continue': return { ...state, fetchStatus: 'fetching' }
    case 'invalidate': return { ...state, isInvalidated: true }
    case 'setState': return { ...state, ...action.state }
  }
}

export class Query<T = unknown> extends Removable {
  readonly queryKey: QueryKey
  readonly queryHash: string
  state: QueryState<T>
  observers = new Set<QueryObserverPort>()
  private retryer?: ReturnType<typeof createRetryer<T>>
  private inFlight?: Promise<T>
  private revertState?: QueryState<T>

  constructor(
    public options: QueryOptions<T>,
    private remove: () => void,
    private notify: () => void,
  ) {
    super()
    this.queryKey = options.queryKey
    this.queryHash = hashKey(options.queryKey)
    this.state = {
      data: options.initialData, error: null,
      status: options.initialData === undefined ? 'pending' : 'success',
      fetchStatus: 'idle',
      dataUpdatedAt: options.initialData === undefined ? 0 : Date.now(),
      isInvalidated: false, failureCount: 0,
    }
    this.updateGcTime(options.gcTime)
    this.scheduleGc()
  }
  get promise() { return this.inFlight }
  setOptions(options: QueryOptions<T>) {
    this.options = options
    this.updateGcTime(options.gcTime)
  }
  setState(state: Partial<QueryState<T>>) { this.dispatch({ type: 'setState', state }) }
  setData(data: T, updatedAt = Date.now(), manual = true) {
    this.dispatch({ type: 'success', data, updatedAt, manual })
    if (manual && this.inFlight) { this.revertState = this.state }
    return data
  }
  invalidate() { this.dispatch({ type: 'invalidate' }) }
  isActive() { return [...this.observers].some((observer) => observer.options.enabled !== false) }
  isStale() {
    return this.observers.size > 0
      ? [...this.observers].some((observer) => observer.getCurrentResult().isStale)
      : this.state.data === undefined || this.state.isInvalidated
  }
  isStaleByTime(staleTime: StaleTime = 0) {
    if (this.state.data === undefined) { return true }
    if (staleTime === 'static') { return false }
    return this.state.isInvalidated || Date.now() >= this.state.dataUpdatedAt + staleTime
  }
  addObserver(observer: QueryObserverPort) {
    this.observers.add(observer)
    this.clearGcTimeout()
  }
  removeObserver(observer: QueryObserverPort) {
    this.observers.delete(observer)
    if (this.observers.size === 0) { this.scheduleGc() }
  }
  onFocus() {
    const observer = [...this.observers].find((item) => item.shouldFetchOnWindowFocus())
    void observer?.refetch().catch(() => {})
    this.retryer?.continue()
  }
  onOnline() {
    const observer = [...this.observers].find((item) => item.shouldFetchOnReconnect())
    void observer?.refetch().catch(() => {})
    this.retryer?.continue()
  }
  fetch(initialPromise?: Promise<T>): Promise<T> {
    if (this.inFlight) { return this.inFlight }
    const controller = new AbortController()
    this.revertState = this.state
    const retryer = createRetryer({
      ...this.options,
      fn: () => {
        if (initialPromise) {
          const first = initialPromise
          initialPromise = undefined
          return first
        }
        if (!this.options.queryFn) { throw new Error('Missing queryFn') }
        return this.options.queryFn({ queryKey: this.queryKey, signal: controller.signal })
      },
      onFail: (count) => this.dispatch({ type: 'failed', count }),
      onPause: () => this.dispatch({ type: 'pause' }),
      onContinue: () => this.dispatch({ type: 'continue' }),
      onCancel: () => controller.abort(),
    })
    this.retryer = retryer
    this.inFlight = retryer.promise.then((data) => {
      if (data === undefined) { throw new Error('Query data cannot be undefined') }
      this.setData(data, Date.now(), false)
      return data
    }).catch((error: unknown) => {
      if (error instanceof CancelledError) {
        this.setState({ ...this.revertState, fetchStatus: 'idle' })
      } else {
        this.dispatch({ type: 'error', error })
      }
      throw error
    }).finally(() => {
      this.inFlight = undefined
      this.retryer = undefined
      this.revertState = undefined
      this.scheduleGc()
    })
    this.dispatch({ type: 'fetch' })
    retryer.start()
    return this.inFlight
  }
  async cancel() {
    const pending = this.inFlight
    this.retryer?.cancel()
    await pending?.catch(() => {})
  }
  override destroy() { super.destroy(); void this.cancel() }
  protected optionalRemove() {
    if (this.observers.size === 0 && this.state.fetchStatus === 'idle') { this.remove() }
  }
  private dispatch(action: Action<T>) {
    this.state = queryReducer(this.state, action)
    notifyManager.batch(() => {
      [...this.observers].forEach((observer) => observer.onQueryUpdate())
      this.notify()
    })
  }
}
