import { QueryClient as RealClient } from '@tanstack/query-core'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createFakeFetcher, deferred } from '../01-server-state/fakeFetcher'
import { QueryClient } from '../mini/queryClient'
import { CancelledError, createRetryer, defaultRetryDelay } from '../mini/retryer'
import { onlineManager } from '../mini/onlineManager'

beforeEach(() => vi.useFakeTimers())
afterEach(() => { onlineManager.setOnline(true); vi.clearAllTimers(); vi.useRealTimers() })

it('Query.fetch: concurrent calls -> same mini promise and one fetcher invocation', async () => {
  const client = new QueryClient()
  const gate = deferred<number>()
  const queryFn = vi.fn(() => gate.promise)
  const query = client.queryCache.build({ queryKey: ['x'], queryFn })

  const first = query.fetch()
  const second = query.fetch()
  gate.resolve(7)

  expect(first).toBe(second)
  expect(await Promise.all([first, second])).toEqual([7, 7])
  expect(queryFn).toHaveBeenCalledTimes(1)
  client.clear()
})

it('deduplication: mini and installed core -> one shared operation per key', async () => {
  const mini = new QueryClient()
  const real = new RealClient()
  const gateA = deferred<string>()
  const gateB = deferred<string>()
  const fnA = vi.fn(() => gateA.promise)
  const fnB = vi.fn(() => gateB.promise)

  const miniCalls = [mini.fetchQuery({ queryKey: ['x'], queryFn: fnA }), mini.fetchQuery({ queryKey: ['x'], queryFn: fnA })]
  const realCalls = [real.fetchQuery({ queryKey: ['x'], queryFn: fnB }), real.fetchQuery({ queryKey: ['x'], queryFn: fnB })]
  gateA.resolve('same')
  gateB.resolve('same')

  expect(await Promise.all(miniCalls)).toEqual(await Promise.all(realCalls))
  expect(fnA.mock.calls.length).toBe(fnB.mock.calls.length)
  expect(fnA).toHaveBeenCalledTimes(1)
  mini.clear()
  real.clear()
})

it('retryer: two failures -> 1000ms then 2000ms delay before success', async () => {
  const fn = vi.fn<() => Promise<string>>()
    .mockRejectedValueOnce(new Error('one'))
    .mockRejectedValueOnce(new Error('two'))
    .mockResolvedValue('done')
  const retryer = createRetryer({ fn, retry: 2 })
  const result = retryer.start()

  await vi.advanceTimersByTimeAsync(999)
  expect(fn).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(1)
  expect(fn).toHaveBeenCalledTimes(2)
  await vi.advanceTimersByTimeAsync(1999)
  expect(fn).toHaveBeenCalledTimes(2)
  await vi.advanceTimersByTimeAsync(1)

  await expect(result).resolves.toBe('done')
  expect([0, 1, 2, 5, 10].map(defaultRetryDelay)).toEqual([1000, 2000, 4000, 30000, 30000])
})

it('Query.cancel: fetcher consumes signal -> abort and prior state restored', async () => {
  const client = new QueryClient()
  const fake = createFakeFetcher<string>()
  const query = client.queryCache.build({
    queryKey: ['x'], initialData: 'old',
    queryFn: ({ signal }) => fake.fetcher('x', signal),
  })
  const pending = query.fetch()
  const rejected = expect(pending).rejects.toBeInstanceOf(CancelledError)

  await query.cancel()
  await rejected

  expect(fake.requests[0].signal?.aborted).toBe(true)
  expect(query.state).toMatchObject({ data: 'old', status: 'success', fetchStatus: 'idle' })
  client.clear()
})

it('retryer: offline at start -> no request until explicit continuation', async () => {
  onlineManager.setOnline(false)
  const fn = vi.fn(() => 'ready')
  const paused = vi.fn()
  const retryer = createRetryer({ fn, onPause: paused })

  const promise = retryer.start()
  expect(fn).not.toHaveBeenCalled()
  expect(paused).toHaveBeenCalledTimes(1)
  onlineManager.setOnline(true)
  retryer.continue()

  await expect(promise).resolves.toBe('ready')
})

it('retryer: cancelled during backoff -> no later attempt', async () => {
  const fn = vi.fn(() => Promise.reject(new Error('fail')))
  const retryer = createRetryer({ fn, retry: true })
  const promise = retryer.start()
  const rejected = expect(promise).rejects.toBeInstanceOf(CancelledError)

  await vi.advanceTimersByTimeAsync(0)
  retryer.cancel()
  await vi.advanceTimersByTimeAsync(30_000)
  await rejected

  expect(fn).toHaveBeenCalledTimes(1)
})
