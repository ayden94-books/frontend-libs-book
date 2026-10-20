import { QueryClient, QueryObserver } from '@tanstack/query-core'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { deferred } from '../01-server-state/deferred'

let client: QueryClient
beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(1000)
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } })
})
afterEach(() => { client.clear(); vi.clearAllTimers(); vi.useRealTimers() })

it('같은 Query의 신선도는 Observer마다 다르고 만료 자체는 요청하지 않는다', async () => {
  const queryFn = vi.fn(() => 0)
  const short = new QueryObserver(client, { queryKey: ['time'], initialData: 0, queryFn, staleTime: 10 })
  const long = new QueryObserver(client, { queryKey: ['time'], queryFn, staleTime: 100 })
  const stopShort = short.subscribe(() => {})
  const stopLong = long.subscribe(() => {})

  await vi.advanceTimersByTimeAsync(11)

  expect(short.getCurrentQuery()).toBe(long.getCurrentQuery())
  expect(short.getCurrentResult().isStale).toBe(true)
  expect(long.getCurrentResult().isStale).toBe(false)
  expect(queryFn).not.toHaveBeenCalled()
  stopShort(); stopLong()
})

it('같은 데이터와 select 함수는 선택 결과를 재사용하고 캐시 원본을 바꾸지 않는다', () => {
  const data = [{ id: 1 }]
  const select = vi.fn((rows: typeof data) => rows.length)
  const options = { queryKey: ['select'], initialData: data, enabled: false, select }
  const observer = new QueryObserver(client, options)
  const unsubscribe = observer.subscribe(() => {})

  client.setQueryData(['select'], [{ id: 1 }])
  observer.setOptions(options)

  expect(select).toHaveBeenCalledTimes(1)
  expect(observer.getCurrentResult().data).toBe(1)
  expect(client.getQueryData(['select'])).toEqual([{ id: 1 }])
  observer.setOptions({ ...options, select: (rows) => rows.length + 1 })
  expect(observer.getCurrentResult().data).toBe(2)
  unsubscribe()
})

it('data만 읽은 Observer는 fetching만 바뀌면 알리지 않는다', async () => {
  const gate = deferred<number>()
  const observer = new QueryObserver(client, { queryKey: ['tracked'], initialData: 1, enabled: false, queryFn: () => gate.promise })
  const listener = vi.fn()
  void observer.trackResult(observer.getCurrentResult()).data
  const unsubscribe = observer.subscribe(listener)

  const pending = observer.refetch()

  expect(listener).not.toHaveBeenCalled()
  gate.resolve(1)
  await pending
  expect(listener).not.toHaveBeenCalled()
  client.setQueryData(['tracked'], 2)
  expect(listener).toHaveBeenCalledTimes(1)
  unsubscribe()
})

it('명시적인 all 목록은 fetching 변화도 알린다', async () => {
  const gate = deferred<number>()
  const observer = new QueryObserver(client, { queryKey: ['all'], initialData: 1, enabled: false, queryFn: () => gate.promise, notifyOnChangeProps: 'all' })
  const listener = vi.fn()
  const unsubscribe = observer.subscribe(listener)

  const pending = observer.refetch()

  expect(listener).toHaveBeenCalledTimes(1)
  gate.resolve(1)
  await pending
  expect(listener).toHaveBeenCalledTimes(2)
  unsubscribe()
})

it('명시적인 data 목록은 error를 추적해도 오류만으로 알리지 않는다', async () => {
  const error = new Error('failed')
  const observer = new QueryObserver(client, { queryKey: ['explicit'], initialData: 1, enabled: false, queryFn: () => Promise.reject(error), notifyOnChangeProps: ['data'] })
  const listener = vi.fn()
  void observer.trackResult(observer.getCurrentResult()).error
  const unsubscribe = observer.subscribe(listener)

  await observer.refetch()

  expect(listener).not.toHaveBeenCalled()
  expect(observer.getCurrentResult().error).toBe(error)
  unsubscribe()
})

it('throwOnError는 data만 읽었어도 오류 속성을 알림 조건에 추가한다', async () => {
  const observer = new QueryObserver(client, { queryKey: ['error'], initialData: 1, enabled: false, queryFn: () => Promise.reject(new Error('failed')), throwOnError: true })
  void observer.trackResult(observer.getCurrentResult()).data
  const listener = vi.fn()
  const unsubscribe = observer.subscribe(listener)

  await observer.refetch()

  expect(listener).toHaveBeenCalledTimes(1)
  expect(observer.getCurrentResult().isRefetchError).toBe(true)
  unsubscribe()
})

it('static은 무효화와 always 포커스 요청을 막지만 Infinity는 무효화로 stale이 된다', async () => {
  const fixed = new QueryObserver(client, { queryKey: ['static'], initialData: 1, staleTime: 'static', refetchOnWindowFocus: 'always' })
  const forever = new QueryObserver(client, { queryKey: ['forever'], initialData: 1, staleTime: Infinity })
  const stopFixed = fixed.subscribe(() => {})
  const stopForever = forever.subscribe(() => {})

  await client.invalidateQueries({ refetchType: 'none' })

  expect(fixed.getCurrentResult().isStale).toBe(false)
  expect(fixed.shouldFetchOnWindowFocus()).toBe(false)
  expect(forever.getCurrentResult().isStale).toBe(true)
  stopFixed(); stopForever()
})

it('select 오류는 캐시의 성공 상태를 바꾸지 않고 다른 키로 이동하면 지워진다', () => {
  const options = { queryKey: ['select-error'], initialData: 1, enabled: false, select: (_value: number): number => { throw new Error('selection') } }
  const observer = new QueryObserver(client, options)
  expect(observer.getCurrentResult().status).toBe('error')
  expect(observer.getCurrentQuery().state.status).toBe('success')

  observer.setOptions({ queryKey: ['empty'], enabled: false, select: options.select })

  expect(observer.getCurrentResult()).toMatchObject({ status: 'pending', error: null })
  observer.destroy()
})
