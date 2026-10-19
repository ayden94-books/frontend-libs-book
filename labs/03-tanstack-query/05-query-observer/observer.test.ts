import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { QueryClient } from '../mini/queryClient'
import { QueryObserver } from '../mini/queryObserver'
import { deferred } from '../01-server-state/fakeFetcher'

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(1000) })
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers() })

it('QueryObserver: same cache with different staleTime -> independent stale results', async () => {
  const client = new QueryClient()
  client.setQueryData(['x'], 1)
  const short = new QueryObserver(client, { queryKey: ['x'], staleTime: 100 })
  const long = new QueryObserver(client, { queryKey: ['x'], staleTime: 1000 })
  const a = short.subscribe(() => {})
  const b = long.subscribe(() => {})

  await vi.advanceTimersByTimeAsync(101)

  expect(short.query).toBe(long.query)
  expect(short.getCurrentResult().isStale).toBe(true)
  expect(long.getCurrentResult().isStale).toBe(false)
  a(); b(); client.clear()
})

it('QueryObserver.select: same input and function -> memoized output without cache rewrite', () => {
  const client = new QueryClient()
  const input = { items: [1, 2] }
  const select = vi.fn((value: typeof input) => value.items.length)
  const observer = new QueryObserver(client, {
    queryKey: ['x'], initialData: input, staleTime: Infinity, select,
  })

  observer.updateResult()
  observer.query.invalidate()
  observer.updateResult()

  expect(select).toHaveBeenCalledTimes(1)
  expect(observer.getCurrentResult().data).toBe(2)
  expect(observer.query.state.data).toBe(input)
  client.clear()
})

it('trackResult: only data read -> fetching transitions do not notify', async () => {
  const client = new QueryClient()
  const gate = deferred<number>()
  const observer = new QueryObserver(client, {
    queryKey: ['x'], initialData: 1, staleTime: Infinity, queryFn: () => gate.promise,
  })
  expect(observer.trackResult().data).toBe(1)
  const listener = vi.fn()
  const stop = observer.subscribe(listener)

  const pending = observer.refetch()
  expect(listener).not.toHaveBeenCalled()
  gate.resolve(2)
  await pending

  expect(listener).toHaveBeenCalledTimes(1)
  stop(); client.clear()
})

it('notifyOnChangeProps: explicit all -> fetching transition not filtered', async () => {
  const client = new QueryClient()
  const gate = deferred<number>()
  const observer = new QueryObserver(client, {
    queryKey: ['x'], initialData: 1, staleTime: Infinity, queryFn: () => gate.promise,
    notifyOnChangeProps: 'all',
  })
  const listener = vi.fn()
  const stop = observer.subscribe(listener)

  const pending = observer.refetch()
  expect(listener).toHaveBeenCalledTimes(1)
  gate.resolve(1)
  await pending

  expect(listener).toHaveBeenCalledTimes(2)
  stop(); client.clear()
})

it('refetch decisions: fresh, always, disabled and static -> distinct outcomes', () => {
  const client = new QueryClient()
  const observer = new QueryObserver(client, {
    queryKey: ['x'], initialData: 1, staleTime: Infinity,
  })

  expect(observer.shouldFetchOnWindowFocus()).toBe(false)
  observer.setOptions({ ...observer.options, refetchOnWindowFocus: 'always' })
  expect(observer.shouldFetchOnWindowFocus()).toBe(true)
  observer.setOptions({ ...observer.options, staleTime: 'static' })
  expect(observer.shouldFetchOnWindowFocus()).toBe(false)
  observer.setOptions({ ...observer.options, staleTime: 0, enabled: false })
  expect(observer.getCurrentResult().isStale).toBe(false)

  client.clear()
})
