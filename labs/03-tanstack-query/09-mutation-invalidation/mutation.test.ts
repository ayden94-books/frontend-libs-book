import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { deferred } from '../01-server-state/fakeFetcher'
import { QueryClient } from '../mini/queryClient'
import { MutationCache } from '../mini/mutationCache'
import { MutationObserver } from '../mini/mutationObserver'
import { QueryObserver } from '../mini/queryObserver'

beforeEach(() => vi.useFakeTimers())
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers() })

it('Mutation: successful execution -> awaited cache, option, per-call callback order', async () => {
  const calls: string[] = []
  const client = new QueryClient(new MutationCache({
    onMutate: () => { calls.push('cache mutate') },
    onSuccess: () => { calls.push('cache success') },
    onSettled: () => { calls.push('cache settled') },
  }))
  const observer = new MutationObserver(client, {
    mutationKey: ['save'],
    onMutate: (value: number, context) => {
      expect(context.client).toBe(client)
      calls.push('option mutate')
      return { previous: value - 1 }
    },
    mutationFn: (value: number) => { calls.push('fn'); return value * 2 },
    onSuccess: (data, variables, rollback, context) => {
      expect([data, variables, rollback?.previous, context.mutationKey]).toEqual([4, 2, 1, ['save']])
      calls.push('option success')
    },
    onSettled: () => { calls.push('option settled') },
  })
  const stop = observer.subscribe(() => {})

  await observer.mutate(2, {
    onSuccess: () => { calls.push('call success') },
    onSettled: () => { calls.push('call settled') },
  })

  expect(calls).toEqual(['cache mutate', 'option mutate', 'fn', 'cache success',
    'option success', 'cache settled', 'option settled', 'call success', 'call settled'])
  stop(); client.clear()
})

it('Mutation: async success callback pending -> status remains pending', async () => {
  const client = new QueryClient()
  const entered = deferred<void>()
  const finish = deferred<void>()
  const observer = new MutationObserver(client, {
    mutationFn: () => 1,
    onSuccess: () => { entered.resolve(); return finish.promise },
  })

  const pending = observer.mutate(undefined)
  await entered.promise

  expect(observer.getCurrentResult()?.status).toBe('pending')
  finish.resolve()
  await pending
  expect(observer.getCurrentResult()?.status).toBe('success')
  client.clear()
})

it('optimistic update: server rejects -> rollback restores captured snapshot then invalidates', async () => {
  const client = new QueryClient()
  client.setQueryData(['todos'], ['original'])
  const entered = deferred<void>()
  const request = deferred<string>()
  const error = new Error('denied')
  const observer = new MutationObserver(client, {
    onMutate: async (title: string) => {
      await client.cancelQueries({ queryKey: ['todos'] })
      const previous = client.getQueryData<string[]>(['todos'])
      client.setQueryData<string[]>(['todos'], (old = []) => [...old, title])
      return previous
    },
    mutationFn: () => { entered.resolve(); return request.promise },
    onError: (_error, _title, previous) => {
      if (previous) { client.setQueryData(['todos'], previous) }
    },
    onSettled: () => client.invalidateQueries({ queryKey: ['todos'], refetchType: 'none' }),
  })
  const pending = observer.mutate('optimistic')
  const rejected = expect(pending).rejects.toBe(error)
  await entered.promise
  expect(client.getQueryData(['todos'])).toEqual(['original', 'optimistic'])

  request.reject(error)
  await rejected

  expect(client.getQueryData(['todos'])).toEqual(['original'])
  expect(client.queryCache.getAll()[0].state.isInvalidated).toBe(true)
  client.clear()
})

it('invalidateQueries: default policy -> active refetches while inactive only invalidates', async () => {
  const client = new QueryClient()
  const fn = vi.fn(() => 'new')
  const active = new QueryObserver(client, {
    queryKey: ['todos', 1], initialData: 'old', staleTime: Infinity, queryFn: fn,
  })
  const inactive = client.queryCache.build({ queryKey: ['todos', 2], initialData: 'other' })
  const stop = active.subscribe(() => {})

  await client.invalidateQueries({ queryKey: ['todos'] })

  expect(fn).toHaveBeenCalledTimes(1)
  expect(active.getCurrentResult().data).toBe('new')
  expect(inactive.state.isInvalidated).toBe(true)
  stop(); client.clear()
})

it('MutationObserver: second call replaces observation -> only latest per-call callbacks run', async () => {
  const client = new QueryClient()
  const first = deferred<number>()
  const second = deferred<number>()
  const optionSuccess = vi.fn()
  const oldSuccess = vi.fn()
  const newSuccess = vi.fn()
  const observer = new MutationObserver(client, {
    mutationFn: (value: number) => value === 1 ? first.promise : second.promise,
    onSuccess: optionSuccess,
  })
  const stop = observer.subscribe(() => {})
  const a = observer.mutate(1, { onSuccess: oldSuccess })
  const b = observer.mutate(2, { onSuccess: newSuccess })

  second.resolve(2); first.resolve(1)
  await Promise.all([a, b])

  expect(optionSuccess).toHaveBeenCalledTimes(2)
  expect(oldSuccess).not.toHaveBeenCalled()
  expect(newSuccess).toHaveBeenCalledTimes(1)
  expect(client.mutationCache.getAll()).toHaveLength(2)
  stop(); client.clear()
})
