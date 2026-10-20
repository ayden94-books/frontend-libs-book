import { QueryClient, QueryObserver } from '@tanstack/query-core'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { deferred } from './deferred'

let client: QueryClient
beforeEach(() => {
  vi.useFakeTimers()
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } })
})
afterEach(() => {
  client.clear()
  vi.useRealTimers()
})

it('데이터 없는 비활성 Observer는 pending이면서 idle이다', () => {
  const observer = new QueryObserver(client, { queryKey: ['idle'], enabled: false })

  expect(observer.getCurrentResult()).toMatchObject({ status: 'pending', fetchStatus: 'idle', isLoading: false })
  observer.destroy()
})

it('기존 데이터의 재요청은 success와 fetching을 함께 유지한다', async () => {
  const gate = deferred<number>()
  const query = client.getQueryCache().build(client, {
    queryKey: ['count'], initialData: 0, queryFn: () => gate.promise,
  })

  const pending = query.fetch()

  expect(query.state).toMatchObject({ data: 0, status: 'success', fetchStatus: 'fetching' })
  gate.resolve(1)
  await pending
  expect(query.state).toMatchObject({ data: 1, status: 'success', fetchStatus: 'idle' })
})

it('백그라운드 요청이 실패해도 기존 데이터와 오류가 함께 남는다', async () => {
  client.setQueryData(['count'], 7)
  const error = new Error('offline')

  await expect(client.fetchQuery({ queryKey: ['count'], queryFn: () => Promise.reject(error) })).rejects.toBe(error)

  expect(client.getQueryState(['count'])).toMatchObject({
    data: 7, error, status: 'error', fetchStatus: 'idle', isInvalidated: true,
  })
})

it('초기 데이터의 성공 상태는 실제 갱신 횟수를 늘리지 않는다', () => {
  const query = client.getQueryCache().build(client, { queryKey: ['initial'], initialData: false })

  expect(query.state).toMatchObject({ data: false, status: 'success', dataUpdateCount: 0, fetchStatus: 'idle' })
})
