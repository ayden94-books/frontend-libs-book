import { QueryClient, QueryObserver } from '@tanstack/query-core'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { deferred } from '../01-server-state/deferred'

let client: QueryClient
beforeEach(() => { vi.useFakeTimers(); client = new QueryClient({ defaultOptions: { queries: { retry: false } } }) })
afterEach(() => { client.clear(); vi.clearAllTimers(); vi.useRealTimers() })

it('마지막 Observer가 떠난 뒤 gcTime 경계에서만 제거된다', async () => {
  const observer = new QueryObserver(client, { queryKey: ['gc'], initialData: 1, enabled: false, gcTime: 100 })
  const unsubscribe = observer.subscribe(() => {})

  unsubscribe()

  await vi.advanceTimersByTimeAsync(99)
  expect(client.getQueryData(['gc'])).toBe(1)
  await vi.advanceTimersByTimeAsync(1)
  expect(client.getQueryCache().find({ queryKey: ['gc'] })).toBeUndefined()
})

it('재구독은 이전 GC를 취소하고 다음 해제부터 새 기간을 센다', async () => {
  const observer = new QueryObserver(client, { queryKey: ['again'], initialData: 1, enabled: false, gcTime: 100 })
  observer.subscribe(() => {})()
  await vi.advanceTimersByTimeAsync(60)
  const unsubscribe = observer.subscribe(() => {})
  await vi.advanceTimersByTimeAsync(100)
  expect(client.getQueryData(['again'])).toBe(1)

  unsubscribe()

  await vi.advanceTimersByTimeAsync(99)
  expect(client.getQueryData(['again'])).toBe(1)
  await vi.advanceTimersByTimeAsync(1)
  expect(client.getQueryData(['again'])).toBeUndefined()
})

it('요청이 gcTime보다 길면 완료 후 새 GC 기간을 기다린다', async () => {
  const gate = deferred<number>()
  const observer = new QueryObserver(client, { queryKey: ['fetching'], initialData: 1, enabled: false, queryFn: () => gate.promise, gcTime: 10 })
  const unsubscribe = observer.subscribe(() => {})
  const pending = observer.refetch()
  unsubscribe()
  await vi.advanceTimersByTimeAsync(20)
  expect(client.getQueryState(['fetching'])?.fetchStatus).toBe('fetching')

  gate.resolve(2)
  await pending

  await vi.advanceTimersByTimeAsync(9)
  expect(client.getQueryData(['fetching'])).toBe(2)
  await vi.advanceTimersByTimeAsync(1)
  expect(client.getQueryData(['fetching'])).toBeUndefined()
})

it('새 옵션의 짧은 gcTime은 Query가 기억한 긴 기간을 줄이지 못한다', () => {
  const query = client.getQueryCache().build(client, { queryKey: ['long'], gcTime: 100 })

  query.setOptions({ queryKey: ['long'], gcTime: 10 })

  expect(query.gcTime).toBe(100)
})

it('enabled가 false여도 구독된 Observer는 Query의 GC를 막는다', async () => {
  const observer = new QueryObserver(client, { queryKey: ['disabled'], initialData: 1, enabled: false, gcTime: 0 })
  const unsubscribe = observer.subscribe(() => {})

  await vi.advanceTimersByTimeAsync(100)

  expect(client.getQueryData(['disabled'])).toBe(1)
  unsubscribe()
  expect(client.getQueryData(['disabled'])).toBe(1)
  await vi.advanceTimersByTimeAsync(0)
  expect(client.getQueryData(['disabled'])).toBeUndefined()
})

it('한 번도 구독하지 않은 Query도 생성 시 예약한 GC로 제거된다', async () => {
  client.getQueryCache().build(client, { queryKey: ['unused'], gcTime: 10 })

  await vi.advanceTimersByTimeAsync(10)

  expect(client.getQueryCache().find({ queryKey: ['unused'] })).toBeUndefined()
})
