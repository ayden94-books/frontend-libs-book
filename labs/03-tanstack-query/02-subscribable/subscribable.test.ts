import { QueryCache, QueryClient, QueryObserver } from '@tanstack/query-core'
import { expect, it, vi } from 'vitest'

class RecordingCache extends QueryCache {
  added = 0
  removed = 0
  protected override onSubscribe() { this.added++ }
  protected override onUnsubscribe() { this.removed++ }
}

it('같은 리스너를 두 번 등록해도 한 번의 해제로 제거된다', () => {
  const cache = new RecordingCache()
  const listener = vi.fn()
  const first = cache.subscribe(listener)
  const second = cache.subscribe(listener)

  first()
  second()

  expect(cache.hasListeners()).toBe(false)
  expect(cache.added).toBe(2)
  expect(cache.removed).toBe(2)
})

it('해제 함수를 반복 호출하면 훅도 반복 호출되지만 리스너는 남지 않는다', () => {
  const cache = new RecordingCache()
  const unsubscribe = cache.subscribe(vi.fn())

  unsubscribe()
  unsubscribe()

  expect(cache.removed).toBe(2)
  expect(cache.hasListeners()).toBe(false)
})

it('구조 분해한 subscribe도 원래 캐시의 갱신을 구독한다', () => {
  const cache = new QueryCache()
  const client = new QueryClient({ queryCache: cache, defaultOptions: { queries: { gcTime: Infinity } } })
  const { subscribe } = cache
  const listener = vi.fn()
  const unsubscribe = subscribe(listener)

  client.setQueryData(['one'], 1)

  expect(listener.mock.calls.map(([event]) => event.type)).toEqual(['added', 'updated'])
  unsubscribe()
  client.setQueryData(['one'], 2)
  expect(listener).toHaveBeenCalledTimes(2)
  client.clear()
})

it('Observer의 마지막 리스너가 떠날 때만 Query에서 분리된다', () => {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } })
  const observer = new QueryObserver(client, { queryKey: ['one'], enabled: false })
  const first = observer.subscribe(vi.fn())
  const second = observer.subscribe(vi.fn())
  const query = observer.getCurrentQuery()

  first()

  expect(query.getObserversCount()).toBe(1)
  second()
  expect(query.getObserversCount()).toBe(0)
  client.clear()
})
