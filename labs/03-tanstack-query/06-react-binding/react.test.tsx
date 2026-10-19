import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { deferred } from '../01-server-state/fakeFetcher'
import { QueryClient } from '../mini/queryClient'
import { QueryClientProvider } from '../mini/QueryClientProvider'
import { IsRestoringProvider } from '../mini/IsRestoringProvider'
import { useBaseQuery } from '../mini/useBaseQuery'

beforeEach(() => vi.useFakeTimers())
afterEach(() => { cleanup(); vi.clearAllTimers(); vi.useRealTimers() })

it('useBaseQuery: two components share one key -> one request and both DOM nodes update', async () => {
  const client = new QueryClient()
  const gate = deferred<string>()
  const fn = vi.fn(() => gate.promise)
  function View() {
    const result = useBaseQuery({ queryKey: ['x'], queryFn: fn, staleTime: Infinity })
    return <output>{result.data ?? result.fetchStatus}</output>
  }
  const view = render(<QueryClientProvider client={client}><View /><View /></QueryClientProvider>)
  expect(view.getAllByText('fetching')).toHaveLength(2)

  await act(async () => {
    gate.resolve('ready')
    await client.queryCache.getAll()[0].promise
    await vi.advanceTimersByTimeAsync(0)
  })

  expect(view.getAllByText('ready')).toHaveLength(2)
  expect(fn).toHaveBeenCalledTimes(1)
  view.unmount(); client.clear()
})

it('IsRestoringProvider: restoration active -> defer subscription and fetch until released', async () => {
  const client = new QueryClient()
  const gate = deferred<string>()
  const fn = vi.fn(() => gate.promise)
  function View() {
    const result = useBaseQuery({ queryKey: ['x'], queryFn: fn })
    return <output>{result.data ?? result.fetchStatus}</output>
  }
  const tree = (restoring: boolean) => (
    <QueryClientProvider client={client}>
      <IsRestoringProvider value={restoring}><View /></IsRestoringProvider>
    </QueryClientProvider>
  )
  const view = render(tree(true))
  expect(view.getByText('idle')).toBeTruthy()
  expect(fn).not.toHaveBeenCalled()

  view.rerender(tree(false))
  await act(async () => {
    gate.resolve('restored')
    await client.queryCache.getAll()[0].promise
    await vi.advanceTimersByTimeAsync(0)
  })

  expect(view.getByText('restored')).toBeTruthy()
  expect(fn).toHaveBeenCalledTimes(1)
  view.unmount(); client.clear()
})

it('useBaseQuery: key changes during fetch -> late old response cannot replace new key', async () => {
  const client = new QueryClient()
  const old = deferred<string>()
  const next = deferred<string>()
  function View({ id }: { id: string }) {
    const result = useBaseQuery({
      queryKey: ['item', id], queryFn: () => id === 'a' ? old.promise : next.promise,
      staleTime: Infinity,
    })
    return <output>{result.data ?? 'pending'}</output>
  }
  const tree = (id: string) => <QueryClientProvider client={client}><View id={id} /></QueryClientProvider>
  const view = render(tree('a'))
  const oldRun = client.queryCache.getAll()[0].promise
  view.rerender(tree('b'))
  const nextRun = client.queryCache.getAll()[1].promise

  await act(async () => {
    next.resolve('new')
    await nextRun
    old.resolve('old')
    await oldRun
    await vi.advanceTimersByTimeAsync(0)
  })

  expect(view.getByText('new')).toBeTruthy()
  expect(client.getQueryData(['item', 'a'])).toBe('old')
  view.unmount(); client.clear()
})
