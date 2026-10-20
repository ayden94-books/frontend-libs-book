import { MutationCache, MutationObserver, QueryClient, QueryObserver } from '@tanstack/query-core'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { deferred } from '../01-server-state/deferred'

let client: QueryClient
beforeEach(() => {
  vi.useFakeTimers()
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { gcTime: Infinity } } })
})
afterEach(() => { client.clear(); vi.clearAllTimers(); vi.useRealTimers() })

it('성공 콜백은 Cache와 옵션을 종류별로 거친 뒤 per-call과 리스너를 호출한다', async () => {
  const calls: string[] = []
  client = new QueryClient({
    mutationCache: new MutationCache({
      onMutate: () => { calls.push('cache mutate') },
      onSuccess: () => { calls.push('cache success') },
      onSettled: () => { calls.push('cache settled') },
    }),
    defaultOptions: { mutations: { gcTime: Infinity } },
  })
  const observer = new MutationObserver<number, Error, number, string>(client, {
    onMutate: () => { calls.push('option mutate'); return 'snapshot' },
    mutationFn: async (value) => { calls.push('fn'); return value + 1 },
    onSuccess: (data, variables, context, execution) => {
      calls.push('option success')
      expect([data, variables, context, execution.client]).toEqual([3, 2, 'snapshot', client])
    },
    onSettled: () => { calls.push('option settled') },
  })
  const unsubscribe = observer.subscribe((result) => { if (result.isSuccess) calls.push('listener') })

  await observer.mutate(2, {
    onSuccess: () => { calls.push('call success') },
    onSettled: () => { calls.push('call settled') },
  })

  expect(calls).toEqual(['cache mutate', 'option mutate', 'fn', 'cache success', 'option success', 'cache settled', 'option settled', 'call success', 'call settled', 'listener'])
  unsubscribe()
})

it('옵션 onSuccess가 끝나기 전에는 Mutation이 pending으로 남는다', async () => {
  const entered = deferred<void>()
  const gate = deferred<void>()
  const observer = new MutationObserver(client, {
    mutationFn: async () => 1,
    onSuccess: () => { entered.resolve(undefined); return gate.promise },
  })
  const unsubscribe = observer.subscribe(() => {})
  const pending = observer.mutate(undefined)
  await entered.promise
  expect(observer.getCurrentResult().status).toBe('pending')

  gate.resolve(undefined)

  await expect(pending).resolves.toBe(1)
  expect(observer.getCurrentResult().status).toBe('success')
  unsubscribe()
})

it('실패 콜백도 Cache와 옵션을 거쳐 per-call에 도착하고 원래 오류를 반환한다', async () => {
  const calls: string[] = []
  const error = new Error('server')
  client = new QueryClient({
    mutationCache: new MutationCache({ onError: () => { calls.push('cache error') }, onSettled: () => { calls.push('cache settled') } }),
    defaultOptions: { mutations: { gcTime: Infinity } },
  })
  const observer = new MutationObserver(client, {
    mutationFn: () => Promise.reject(error),
    onError: () => { calls.push('option error') },
    onSettled: () => { calls.push('option settled') },
  })
  const unsubscribe = observer.subscribe((result) => { if (result.isError) calls.push('listener') })

  await expect(observer.mutate(undefined, {
    onError: () => { calls.push('call error') }, onSettled: () => { calls.push('call settled') },
  })).rejects.toBe(error)

  expect(calls).toEqual(['cache error', 'option error', 'cache settled', 'option settled', 'call error', 'call settled', 'listener'])
  unsubscribe()
})

it('한 명령의 낙관적 갱신이 실패하면 실행별 스냅샷을 복원하고 무효화한다', async () => {
  client.setQueryData(['count'], 1)
  const started = deferred<void>()
  const gate = deferred<number>()
  const error = new Error('rejected')
  const observer = new MutationObserver<number, Error, number, number | undefined>(client, {
    onMutate: async (value) => {
      await client.cancelQueries({ queryKey: ['count'] })
      const previous = client.getQueryData<number>(['count'])
      client.setQueryData(['count'], value)
      return previous
    },
    mutationFn: () => { started.resolve(undefined); return gate.promise },
    onError: (_error, _variables, previous) => { client.setQueryData(['count'], previous) },
    onSettled: () => client.invalidateQueries({ queryKey: ['count'], refetchType: 'none' }),
  })
  const pending = observer.mutate(2)
  const rejected = expect(pending).rejects.toBe(error)
  await started.promise
  expect(client.getQueryData(['count'])).toBe(2)

  gate.reject(error)

  await rejected
  expect(client.getQueryState(['count'])).toMatchObject({ data: 1, isInvalidated: true })
  observer.reset()
})

it('기본 무효화는 비활성 Query에도 표시하지만 활성 Query만 다시 가져온다', async () => {
  const activeFn = vi.fn(async () => 2)
  const inactiveFn = vi.fn(async () => 3)
  const observer = new QueryObserver(client, { queryKey: ['rows', 'active'], initialData: 1, queryFn: activeFn, refetchOnMount: false })
  const unsubscribe = observer.subscribe(() => {})
  client.getQueryCache().build(client, { queryKey: ['rows', 'inactive'], queryFn: inactiveFn })
  client.setQueryData(['rows', 'inactive'], 1)

  await client.invalidateQueries({ queryKey: ['rows'] })

  expect(activeFn).toHaveBeenCalledTimes(1)
  expect(inactiveFn).not.toHaveBeenCalled()
  expect(client.getQueryState(['rows', 'inactive'])?.isInvalidated).toBe(true)
  unsubscribe()
})

it('연속 mutate는 두 명령을 실행하지만 per-call 콜백은 현재 관찰한 명령만 받는다', async () => {
  const firstGate = deferred<number>()
  const secondGate = deferred<number>()
  const optionsCalls: number[] = []
  const callCalls: number[] = []
  const observer = new MutationObserver(client, {
    mutationKey: ['save'],
    mutationFn: (value: number) => value === 1 ? firstGate.promise : secondGate.promise,
    onSuccess: (data) => { optionsCalls.push(data) },
  })
  const unsubscribe = observer.subscribe(() => {})
  const first = observer.mutate(1, { onSuccess: (data) => { callCalls.push(data) } })
  const second = observer.mutate(2, { onSuccess: (data) => { callCalls.push(data) } })

  secondGate.resolve(2)
  await second
  firstGate.resolve(1)
  await first

  expect(client.getMutationCache().getAll()).toHaveLength(2)
  expect(optionsCalls).toEqual([2, 1])
  expect(callCalls).toEqual([2])
  unsubscribe()
})

it('같은 scope의 두 명령은 합쳐지지 않고 첫 실행이 끝난 뒤 다음 함수를 시작한다', async () => {
  const enteredFirst = deferred<void>()
  const enteredSecond = deferred<void>()
  const firstGate = deferred<number>()
  const secondGate = deferred<number>()
  const first = client.getMutationCache().build(client, { scope: { id: 'serial' }, mutationFn: () => { enteredFirst.resolve(undefined); return firstGate.promise } })
  const secondFn = vi.fn(() => { enteredSecond.resolve(undefined); return secondGate.promise })
  const second = client.getMutationCache().build(client, { scope: { id: 'serial' }, mutationFn: secondFn })
  const firstPending = first.execute(undefined)
  await enteredFirst.promise
  const secondPending = second.execute(undefined)
  expect(second.state.isPaused).toBe(true)
  expect(secondFn).not.toHaveBeenCalled()

  firstGate.resolve(1)
  await firstPending

  await enteredSecond.promise
  secondGate.resolve(2)
  await expect(secondPending).resolves.toBe(2)
})

it('setQueryData의 undefined 반환은 빈 Query를 새로 만들지 않는다', () => {
  client.setQueryData(['missing'], () => undefined)

  expect(client.getQueryCache().find({ queryKey: ['missing'] })).toBeUndefined()
})
