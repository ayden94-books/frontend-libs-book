import { CancelledError, QueryClient, focusManager, onlineManager } from '@tanstack/query-core'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { deferred } from '../01-server-state/deferred'

let client: QueryClient
beforeEach(() => {
  vi.useFakeTimers()
  onlineManager.setOnline(true)
  focusManager.setFocused(true)
  client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } })
  client.mount()
})
afterEach(() => {
  client.unmount()
  client.clear()
  onlineManager.setOnline(true)
  focusManager.setFocused(undefined)
  vi.clearAllTimers()
  vi.useRealTimers()
})

it('동시 fetch 호출은 프로미스 포장과 무관하게 요청 함수 한 번을 공유한다', async () => {
  const gate = deferred<number>()
  const queryFn = vi.fn(() => gate.promise)
  const query = client.getQueryCache().build(client, { queryKey: ['same'], queryFn })

  const first = query.fetch()
  const second = query.fetch()

  expect(queryFn).toHaveBeenCalledTimes(1)
  gate.resolve(7)
  expect(await Promise.all([first, second])).toEqual([7, 7])
  expect(query.promise).toBeUndefined()
})

it('retry가 2이면 최초 실패 뒤 1초와 2초를 기다려 두 번 더 시도한다', async () => {
  const queryFn = vi.fn<() => Promise<string>>()
    .mockRejectedValueOnce(new Error('first'))
    .mockRejectedValueOnce(new Error('second'))
    .mockResolvedValue('done')

  const pending = client.fetchQuery({ queryKey: ['retry'], queryFn, retry: 2 })

  await vi.advanceTimersByTimeAsync(999)
  expect(queryFn).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(1)
  expect(queryFn).toHaveBeenCalledTimes(2)
  await vi.advanceTimersByTimeAsync(1999)
  expect(queryFn).toHaveBeenCalledTimes(2)
  await vi.advanceTimersByTimeAsync(1)
  await expect(pending).resolves.toBe('done')
  expect(queryFn).toHaveBeenCalledTimes(3)
})

it('기존 데이터가 있는 fetch를 복원 취소하면 신호는 중단되고 이전 데이터로 완료된다', async () => {
  const gate = deferred<number>()
  let signal: AbortSignal | undefined
  client.setQueryData(['cancel'], 1)
  const pending = client.fetchQuery({
    queryKey: ['cancel'],
    queryFn: (context) => { signal = context.signal; return gate.promise },
  })

  await client.cancelQueries({ queryKey: ['cancel'] })

  expect(signal?.aborted).toBe(true)
  await expect(pending).resolves.toBe(1)
  expect(client.getQueryState(['cancel'])).toMatchObject({ data: 1, status: 'success', fetchStatus: 'idle' })
  gate.resolve(2)
  await gate.promise
  expect(client.getQueryData(['cancel'])).toBe(1)
})

it('데이터 없는 최초 fetch를 취소하면 CancelledError로 거부된다', async () => {
  const gate = deferred<number>()
  const pending = client.fetchQuery({ queryKey: ['initial'], queryFn: () => gate.promise })
  const rejected = expect(pending).rejects.toBeInstanceOf(CancelledError)

  await client.cancelQueries({ queryKey: ['initial'] })

  await rejected
  expect(client.getQueryState(['initial'])).toMatchObject({ status: 'pending', fetchStatus: 'idle' })
  gate.resolve(1)
})

it('오프라인의 요청은 paused로 기다리고 연결 사건 뒤 실행된다', async () => {
  onlineManager.setOnline(false)
  const gate = deferred<number>()
  const started = deferred<void>()
  const queryFn = vi.fn(() => { started.resolve(undefined); return gate.promise })
  const pending = client.fetchQuery({ queryKey: ['online'], queryFn })
  expect(client.getQueryState(['online'])?.fetchStatus).toBe('paused')
  expect(queryFn).not.toHaveBeenCalled()

  onlineManager.setOnline(true)

  await started.promise
  gate.resolve(3)
  await expect(pending).resolves.toBe(3)
})
