import { InfiniteQueryObserver, QueryClient } from '@tanstack/query-core'
import type { InfiniteData } from '@tanstack/query-core'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

let client: QueryClient
beforeEach(() => {
  vi.useFakeTimers()
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } })
})
afterEach(() => { client.clear(); vi.clearAllTimers(); vi.useRealTimers() })

it('maxPages는 pages와 pageParams를 같은 방향에서 함께 줄인다', async () => {
  const observer = new InfiniteQueryObserver<number, Error, InfiniteData<number>, string[], number>(client, {
    queryKey: ['window'], initialPageParam: 0, maxPages: 2,
    queryFn: async ({ pageParam }) => pageParam,
    getNextPageParam: (last) => last + 1,
    getPreviousPageParam: (first) => first > 0 ? first - 1 : undefined,
  })
  await observer.refetch()
  await observer.fetchNextPage()

  const next = await observer.fetchNextPage()

  expect(next.data).toEqual({ pages: [1, 2], pageParams: [1, 2] })
  const previous = await observer.fetchPreviousPage()
  expect(previous.data).toEqual({ pages: [0, 1], pageParams: [0, 1] })
  observer.destroy()
})

it('첫 null 매개변수는 요청하지만 다음 null 매개변수는 요청을 끝낸다', async () => {
  const queryFn = vi.fn(async ({ pageParam }: { pageParam: null }) => pageParam)
  const observer = new InfiniteQueryObserver<null, Error, InfiniteData<null>, string[], null>(client, {
    queryKey: ['null'], initialPageParam: null, queryFn, getNextPageParam: () => null,
  })
  await observer.refetch()

  const result = await observer.fetchNextPage()

  expect(queryFn).toHaveBeenCalledTimes(1)
  expect(result.data).toEqual({ pages: [null], pageParams: [null] })
  expect(result.hasNextPage).toBe(false)
  await observer.refetch()
  expect(queryFn.mock.calls[1][0].pageParam).toBeNull()
  observer.destroy()
})

it('전체 재요청은 새 앞 페이지가 제공한 커서로 뒤 페이지를 가져온다', async () => {
  type Page = { value: number; next: number | undefined }
  let changed = false
  const params: number[] = []
  const observer = new InfiniteQueryObserver<Page, Error, InfiniteData<Page>, string[], number>(client, {
    queryKey: ['cursor'], initialPageParam: 0,
    queryFn: async ({ pageParam }) => {
      params.push(pageParam)
      return { value: pageParam, next: pageParam === 0 ? (changed ? 10 : 1) : undefined }
    },
    getNextPageParam: (page) => page.next,
  })
  await observer.refetch()
  await observer.fetchNextPage()
  params.length = 0
  changed = true

  const result = await observer.refetch()

  expect(params).toEqual([0, 10])
  expect(result.data?.pageParams).toEqual([0, 10])
  observer.destroy()
})

it('페이지 재시도는 성공한 첫 페이지 대신 실패한 두 번째 페이지에서 이어 간다', async () => {
  const old = { pages: [10, 11, 12], pageParams: [0, 1, 2] }
  client.setQueryData(['retry-pages'], old)
  const params: number[] = []
  let failed = false
  const observer = new InfiniteQueryObserver<number, Error, InfiniteData<number>, string[], number>(client, {
    queryKey: ['retry-pages'], initialPageParam: 0, retry: 1, retryDelay: 10,
    queryFn: async ({ pageParam }) => {
      params.push(pageParam)
      if (pageParam === 1 && !failed) { failed = true; throw new Error('page') }
      return pageParam
    },
    getNextPageParam: (last) => last + 1,
  })
  const pending = observer.refetch()
  await vi.advanceTimersByTimeAsync(0)
  expect(client.getQueryData(['retry-pages'])).toBe(old)

  await vi.advanceTimersByTimeAsync(10)

  expect((await pending).data?.pages).toEqual([0, 1, 2])
  expect(params).toEqual([0, 1, 1, 2])
  observer.destroy()
})

it('다음 페이지 실패는 기존 페이지를 남기고 전용 오류 플래그로 표시한다', async () => {
  const observer = new InfiniteQueryObserver<number, Error, InfiniteData<number>, string[], number>(client, {
    queryKey: ['page-error'], initialPageParam: 0,
    queryFn: async ({ pageParam }) => { if (pageParam === 1) throw new Error('next'); return pageParam },
    getNextPageParam: (last) => last + 1,
  })
  await observer.refetch()

  const result = await observer.fetchNextPage()

  expect(result.data).toEqual({ pages: [0], pageParams: [0] })
  expect(result.isFetchNextPageError).toBe(true)
  expect(result.isRefetchError).toBe(false)
  observer.destroy()
})
