import { QueryClient, QueryObserver, environmentManager, focusManager, isServer, notifyManager, onlineManager, timeoutManager } from '@tanstack/query-core'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { deferred } from '../01-server-state/deferred'

beforeEach(() => { vi.useFakeTimers(); onlineManager.setOnline(true); focusManager.setFocused(undefined) })
afterEach(() => {
  onlineManager.setOnline(true)
  focusManager.setFocused(undefined)
  environmentManager.setIsServer(() => isServer)
  vi.clearAllTimers()
  vi.useRealTimers()
})

it('중첩 batch의 본문은 즉시 실행되고 예약한 같은 콜백도 두 번 전달된다', async () => {
  const events: string[] = []
  const notify = () => events.push('notify')

  const result = notifyManager.batch(() => {
    events.push('body')
    notifyManager.schedule(notify)
    notifyManager.batch(() => notifyManager.schedule(notify))
    return 7
  })

  expect(result).toBe(7)
  expect(events).toEqual(['body'])
  await vi.advanceTimersByTimeAsync(0)
  expect(events).toEqual(['body', 'notify', 'notify'])
})

it('batch 본문이 오류를 던져도 예약된 알림은 flush된다', async () => {
  const listener = vi.fn()

  expect(() => notifyManager.batch(() => {
    notifyManager.schedule(listener)
    throw new Error('body failed')
  })).toThrow('body failed')

  await vi.advanceTimersByTimeAsync(0)
  expect(listener).toHaveBeenCalledTimes(1)
})

it('포커스 사건은 Client와 Query를 거쳐 오래된 활성 쿼리를 재요청한다', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })
  const started = deferred<void>()
  const gate = deferred<number>()
  const queryFn = vi.fn(() => { started.resolve(undefined); return gate.promise })
  const observer = new QueryObserver(client, { queryKey: ['focus'], initialData: 1, queryFn, refetchOnMount: false })
  const unsubscribe = observer.subscribe(() => {})
  client.mount()
  focusManager.setFocused(false)

  focusManager.setFocused(true)

  await started.promise
  const pending = observer.refetch({ cancelRefetch: false })
  gate.resolve(2)
  await pending
  expect(queryFn).toHaveBeenCalledTimes(1)
  expect(observer.getCurrentResult().data).toBe(2)
  unsubscribe(); client.unmount(); client.clear()
})

it('온라인 setter는 값이 달라진 경우에만 새 상태를 알린다', () => {
  const values: boolean[] = []
  const unsubscribe = onlineManager.subscribe((value) => values.push(value))

  onlineManager.setOnline(false)
  onlineManager.setOnline(false)
  onlineManager.setOnline(true)

  expect(values).toEqual([false, true])
  unsubscribe()
})

it('기본 TimeoutManager는 import 뒤 설치한 가짜 시계를 사용한다', async () => {
  const listener = vi.fn()
  const id = timeoutManager.setTimeout(listener, 10)

  await vi.advanceTimersByTimeAsync(9)

  expect(listener).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  expect(listener).toHaveBeenCalledTimes(1)
  timeoutManager.clearTimeout(id)
})

it('서버 환경 판정을 바꾸면 새 Query의 기본 GC는 Infinity가 된다', () => {
  environmentManager.setIsServer(() => true)
  const client = new QueryClient()

  const query = client.getQueryCache().build(client, { queryKey: ['server'] })

  expect(query.gcTime).toBe(Infinity)
  expect(vi.getTimerCount()).toBe(0)
  client.clear()
})
