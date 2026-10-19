import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { deferred } from '../01-server-state/fakeFetcher'
import { QueryClient } from '../mini/queryClient'
import { QueryObserver } from '../mini/queryObserver'

beforeEach(() => vi.useFakeTimers())
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers() })

it('GC: final observer leaves -> remove only after gcTime', async () => {
  const client = new QueryClient()
  const observer = new QueryObserver(client, {
    queryKey: ['x'], initialData: 1, gcTime: 100, staleTime: Infinity,
  })
  const stop = observer.subscribe(() => {})
  await vi.advanceTimersByTimeAsync(1000)
  expect(client.queryCache.getAll()).toHaveLength(1)

  stop()
  await vi.advanceTimersByTimeAsync(99)
  expect(client.queryCache.getAll()).toHaveLength(1)
  await vi.advanceTimersByTimeAsync(1)

  expect(client.queryCache.getAll()).toHaveLength(0)
})

it('GC: request outlives gcTime -> retain until idle and reschedule', async () => {
  const client = new QueryClient()
  const gate = deferred<number>()
  const query = client.queryCache.build({ queryKey: ['x'], gcTime: 10, queryFn: () => gate.promise })
  const pending = query.fetch()

  await vi.advanceTimersByTimeAsync(10)
  expect(client.queryCache.getAll()).toHaveLength(1)
  gate.resolve(1)
  await pending
  await vi.advanceTimersByTimeAsync(10)

  expect(client.queryCache.getAll()).toHaveLength(0)
})

it('GC: later options request shorter lifetime -> longest lifetime retained', () => {
  const client = new QueryClient()
  const query = client.queryCache.build({ queryKey: ['x'], gcTime: 100 })

  query.setOptions({ queryKey: ['x'], gcTime: 200 })
  query.setOptions({ queryKey: ['x'], gcTime: 10 })

  expect(query.gcTime).toBe(200)
  client.clear()
})
