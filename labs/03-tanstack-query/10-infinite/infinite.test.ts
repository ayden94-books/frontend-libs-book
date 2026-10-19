import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { QueryClient } from '../mini/queryClient'
import { InfiniteQueryObserver } from '../mini/infiniteQueryObserver'

beforeEach(() => vi.useFakeTimers())
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers() })

it('InfiniteQueryObserver: next page exists -> pages and pageParams grow together', async () => {
  const client = new QueryClient()
  const observer = new InfiniteQueryObserver(client, {
    queryKey: ['pages'], initialPageParam: 0, retry: false,
    queryFn: ({ pageParam }) => `page-${pageParam}`,
    getNextPageParam: (_last, _pages, lastParam) => lastParam < 1 ? lastParam + 1 : undefined,
  })

  await observer.refetch()
  await observer.fetchNextPage()
  await observer.fetchNextPage()

  expect(observer.observer.query.state.data).toEqual({
    pages: ['page-0', 'page-1'], pageParams: [0, 1],
  })
  expect(observer.getCurrentResult().hasNextPage).toBe(false)
  client.clear()
})

it('infinite invalidation: after next page -> refetch existing pages instead of appending', async () => {
  const client = new QueryClient()
  const requested: number[] = []
  const observer = new InfiniteQueryObserver(client, {
    queryKey: ['pages'], initialPageParam: 0, retry: false,
    queryFn: ({ pageParam }) => { requested.push(pageParam); return pageParam },
    getNextPageParam: (last) => last + 1,
  })
  await observer.refetch()
  await observer.fetchNextPage()
  requested.length = 0

  await client.invalidateQueries({ queryKey: ['pages'], refetchType: 'all' })

  expect(requested).toEqual([0, 1])
  expect(observer.observer.query.state.data?.pages).toEqual([0, 1])
  client.clear()
})

it('infinite refetch: server cursor changes -> derive later params from newly fetched pages', async () => {
  const client = new QueryClient()
  let step = 1
  const requested: number[] = []
  const observer = new InfiniteQueryObserver(client, {
    queryKey: ['pages'], initialPageParam: 0, retry: false,
    queryFn: ({ pageParam }) => { requested.push(pageParam); return { next: pageParam + step } },
    getNextPageParam: (last) => last.next,
  })
  await observer.refetch()
  await observer.fetchNextPage()
  step = 10
  requested.length = 0

  await observer.refetch()

  expect(requested).toEqual([0, 10])
  expect(observer.observer.query.state.data?.pageParams).toEqual([0, 10])
  client.clear()
})

it('infinite refetch: later page rejects -> preserve entire previous page set', async () => {
  const client = new QueryClient()
  let fail = false
  const observer = new InfiniteQueryObserver(client, {
    queryKey: ['pages'], initialPageParam: 0, retry: false,
    queryFn: ({ pageParam }) => {
      if (fail && pageParam === 1) { throw new Error('page failed') }
      return pageParam
    },
    getNextPageParam: (last) => last + 1,
  })
  await observer.refetch()
  await observer.fetchNextPage()
  const before = observer.observer.query.state.data
  fail = true

  await expect(observer.refetch()).rejects.toThrow('page failed')

  expect(observer.observer.query.state.data).toBe(before)
  client.clear()
})
