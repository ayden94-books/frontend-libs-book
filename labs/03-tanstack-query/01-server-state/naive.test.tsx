import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { createFakeFetcher } from './fakeFetcher'
import { useGuardedQuery, useNaiveQuery } from './useNaiveQuery'

afterEach(cleanup)

it('useNaiveQuery: responses finish in reverse order -> old data overwrites new', async () => {
  const fake = createFakeFetcher<string>()
  const hook = renderHook(({ key }) => useNaiveQuery(key, fake.fetcher), {
    initialProps: { key: 'old' },
  })
  hook.rerender({ key: 'new' })

  await act(async () => { fake.requests[1].resolve('new'); await fake.requests[1].promise })
  expect(hook.result.current).toBe('new')
  await act(async () => { fake.requests[0].resolve('old'); await fake.requests[0].promise })

  expect(hook.result.current).toBe('old')
})

it('useGuardedQuery: obsolete response -> latest data survives', async () => {
  const fake = createFakeFetcher<string>()
  const hook = renderHook(({ key }) => useGuardedQuery(key, fake.fetcher), {
    initialProps: { key: 'old' },
  })
  hook.rerender({ key: 'new' })

  await act(async () => { fake.requests[1].resolve('new'); await fake.requests[1].promise })
  await act(async () => { fake.requests[0].resolve('old'); await fake.requests[0].promise })

  expect(hook.result.current).toBe('new')
})

it('useGuardedQuery: two consumers of one key -> two independent requests', async () => {
  const fake = createFakeFetcher<string>()

  renderHook(() => useGuardedQuery('same', fake.fetcher))
  renderHook(() => useGuardedQuery('same', fake.fetcher))

  expect(fake.requests).toHaveLength(2)
  await act(async () => {
    fake.requests.forEach((request) => request.resolve('shared'))
    await Promise.all(fake.requests.map((request) => request.promise))
  })
})
