import { Component, Suspense } from 'react'
import type { ReactNode } from 'react'
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { deferred } from '../01-server-state/fakeFetcher'
import { QueryClient } from '../mini/queryClient'
import { QueryClientProvider } from '../mini/QueryClientProvider'
import { QueryErrorResetBoundary, createResetBoundary } from '../mini/QueryErrorResetBoundary'
import { useSuspenseQuery } from '../mini/useSuspenseQuery'
import { ensureSuspenseTimers } from '../mini/suspense'
import { getHasError } from '../mini/errorBoundaryUtils'

class ErrorView extends Component<{ children: ReactNode; onReset: () => void }, { error: boolean }> {
  state = { error: false }
  static getDerivedStateFromError() { return { error: true } }
  render() {
    return this.state.error
      ? <button onClick={() => { this.props.onReset(); this.setState({ error: false }) }}>Retry</button>
      : this.props.children
  }
}
beforeEach(() => vi.useFakeTimers())
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.clearAllTimers(); vi.useRealTimers() })

it('useSuspenseQuery: pending promise -> fallback then resolved DOM without duplicate fetch', async () => {
  const client = new QueryClient()
  const gate = deferred<string>()
  const fn = vi.fn(() => gate.promise)
  function View() {
    const result = useSuspenseQuery({ queryKey: ['x'], queryFn: fn, retry: false })
    return <output>{result.data}</output>
  }
  const view = render(<QueryClientProvider client={client}>
    <Suspense fallback="Loading"><View /></Suspense>
  </QueryClientProvider>)
  expect(view.getByText('Loading')).toBeTruthy()

  await act(async () => {
    gate.resolve('Ready')
    await client.queryCache.getAll()[0].promise
    await vi.advanceTimersByTimeAsync(0)
  })

  expect(view.getByText('Ready')).toBeTruthy()
  expect(fn).toHaveBeenCalledTimes(1)
  view.unmount(); client.clear()
})

it('QueryErrorResetBoundary: rejected query then reset -> explicit retry succeeds', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const client = new QueryClient()
  const first = deferred<string>()
  const next = deferred<string>()
  const fn = vi.fn().mockImplementationOnce(() => first.promise).mockImplementation(() => next.promise)
  function View() {
    return <output>{useSuspenseQuery<string>({ queryKey: ['x'], queryFn: fn, retry: false }).data}</output>
  }
  const view = render(<QueryClientProvider client={client}>
    <QueryErrorResetBoundary>{({ reset }) =>
      <ErrorView onReset={reset}><Suspense fallback="Loading"><View /></Suspense></ErrorView>
    }</QueryErrorResetBoundary>
  </QueryClientProvider>)
  const firstRun = client.queryCache.getAll()[0].promise?.catch(() => {})

  await act(async () => { first.reject(new Error('failed')); await firstRun; await vi.advanceTimersByTimeAsync(0) })
  expect(view.getByRole('button', { name: 'Retry' })).toBeTruthy()
  fireEvent.click(view.getByRole('button', { name: 'Retry' }))
  await act(async () => {
    next.resolve('Recovered')
    await client.queryCache.getAll()[0].promise
    await vi.advanceTimersByTimeAsync(0)
  })

  expect(view.getByText('Recovered')).toBeTruthy()
  expect(fn).toHaveBeenCalledTimes(2)
  view.unmount(); client.clear()
})

it('suspense policy: data exists with background error -> no boundary throw', () => {
  const boundary = createResetBoundary()
  const result = {
    data: 1, error: new Error('background'), status: 'error' as const,
    fetchStatus: 'idle' as const, isPending: false, isFetching: false, isStale: true,
  }

  expect(getHasError(result, boundary)).toBe(false)
  expect(ensureSuspenseTimers({ queryKey: ['x'], staleTime: 10, gcTime: 10 }))
    .toMatchObject({ staleTime: 1000, gcTime: 1000 })
  expect(ensureSuspenseTimers({ queryKey: ['x'], staleTime: 'static' }).staleTime).toBe('static')
})
