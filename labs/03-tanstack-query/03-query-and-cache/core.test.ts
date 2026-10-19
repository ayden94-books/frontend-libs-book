import { QueryClient as RealClient, hashKey as realHash, partialMatchKey as realPartial } from '@tanstack/query-core'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { deferred } from '../01-server-state/fakeFetcher'
import { QueryClient } from '../mini/queryClient'
import { QueryObserver } from '../mini/queryObserver'
import { hashKey, partialMatchKey } from '../mini/utils'

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(10_000) })
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers() })

it.each([
  ['posts', { page: 1, filter: 'done' }],
  ['posts', { filter: 'done', page: 1 }],
  ['posts', { nested: { z: 2, a: [3, 4] } }],
  ['posts', { missing: undefined }],
])('hashKey: JSON key %j -> same hash as real core', (...key) => {
  expect(hashKey(key)).toBe(realHash(key))
})

it('partialMatchKey: nested subset -> same direction-sensitive result as real core', () => {
  const actual = ['posts', { filter: { status: 'done', owner: 1 } }]
  const filter = ['posts', { filter: { status: 'done' } }]

  expect(partialMatchKey(actual, filter)).toBe(realPartial(actual, filter))
  expect(partialMatchKey(filter, actual)).toBe(false)
  expect(partialMatchKey([1], [1, undefined])).toBe(false)
})

it('QueryCache: reordered object properties -> one query instance', () => {
  const client = new QueryClient()

  const first = client.queryCache.build({ queryKey: ['x', { a: 1, b: 2 }] })
  const second = client.queryCache.build({ queryKey: ['x', { b: 2, a: 1 }] })

  expect(first).toBe(second)
  client.clear()
})

it('Query: successful data while refetching -> success and fetching coexist', async () => {
  const client = new QueryClient()
  const next = deferred<string>()
  const query = client.queryCache.build({ queryKey: ['x'], initialData: 'cached', queryFn: () => next.promise })

  const pending = query.fetch()

  expect(query.state).toMatchObject({ status: 'success', fetchStatus: 'fetching', data: 'cached' })
  next.resolve('fresh')
  await pending
  expect(query.state).toMatchObject({ status: 'success', fetchStatus: 'idle', data: 'fresh' })
  client.clear()
})

it('Query: background refetch fails -> cached data survives alongside error', async () => {
  const client = new QueryClient()
  const error = new Error('offline')
  const query = client.queryCache.build({
    queryKey: ['x'], initialData: 'cached', retry: false, queryFn: () => Promise.reject(error),
  })

  await expect(query.fetch()).rejects.toBe(error)

  expect(query.state).toMatchObject({ data: 'cached', status: 'error', fetchStatus: 'idle', isInvalidated: true })
  client.clear()
})

it('matchQuery: prefix plus active filter -> only subscribed enabled queries', () => {
  const client = new QueryClient()
  client.setQueryData(['posts', 1], 'one')
  client.setQueryData(['posts', 2], 'two')
  const observer = new QueryObserver(client, { queryKey: ['posts', 1], staleTime: Infinity })
  const unsubscribe = observer.subscribe(() => {})

  expect(client.queryCache.findAll({ queryKey: ['posts'], type: 'active' })).toEqual([observer.query])
  expect(client.queryCache.findAll({ queryKey: ['posts'], exact: true })).toEqual([])

  unsubscribe()
  client.clear()
})

it('Query.isStaleByTime: clock boundary, invalidation and static -> agrees with real core', () => {
  const mini = new QueryClient()
  const real = new RealClient()
  mini.setQueryData(['x'], 'data')
  real.setQueryData(['x'], 'data')
  const a = mini.queryCache.build({ queryKey: ['x'] })
  const b = real.getQueryCache().find({ queryKey: ['x'] })!

  for (const elapsed of [0, 99, 100, 101]) {
    vi.setSystemTime(10_000 + elapsed)
    expect(a.isStaleByTime(100)).toBe(b.isStaleByTime(100))
  }
  a.invalidate()
  b.invalidate()
  expect(a.isStaleByTime(Infinity)).toBe(b.isStaleByTime(Infinity))
  expect(a.isStaleByTime('static')).toBe(b.isStaleByTime('static'))

  mini.clear()
  real.clear()
})
