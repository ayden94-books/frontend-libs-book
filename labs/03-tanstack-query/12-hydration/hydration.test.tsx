import { cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { deferred } from '../01-server-state/fakeFetcher'
import { QueryClient } from '../mini/queryClient'
import { QueryClientProvider } from '../mini/QueryClientProvider'
import { HydrationBoundary } from '../mini/HydrationBoundary'
import { dehydrate, hydrate } from '../mini/hydration'
import { useBaseQuery } from '../mini/useBaseQuery'

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(10_000) })
afterEach(() => { cleanup(); vi.clearAllTimers(); vi.useRealTimers() })

it('dehydrate: success, pending, error -> default snapshot includes only success', async () => {
  const client = new QueryClient()
  client.setQueryData(['success'], 'cached')
  client.queryCache.build({ queryKey: ['pending'] })
  await expect(client.fetchQuery({ queryKey: ['error'], queryFn: () => Promise.reject(new Error('bad')) })).rejects.toThrow('bad')

  const snapshot = dehydrate(client)

  expect(snapshot.queries.map((query) => query.queryKey)).toEqual([['success']])
  client.clear()
})

it('hydrate: incoming timestamps older, equal, newer -> replace only strictly newer data', () => {
  const server = new QueryClient()
  const client = new QueryClient()
  client.setQueryData(['x'], 'local', 200)

  for (const time of [100, 200, 300]) {
    server.setQueryData(['x'], `server-${time}`, time)
    hydrate(client, dehydrate(server))
    expect(client.getQueryData(['x'])).toBe(time > 200 ? 'server-300' : 'local')
  }

  server.clear(); client.clear()
})

it('hydrate: opt-in pending promise -> reuse server work without a client fetcher', async () => {
  const server = new QueryClient()
  const client = new QueryClient()
  const gate = deferred<string>()
  const serverRun = server.fetchQuery({ queryKey: ['x'], queryFn: () => gate.promise })
  const snapshot = dehydrate(server, { shouldDehydrateQuery: () => true })

  hydrate(client, snapshot)
  const clientRun = client.queryCache.getAll()[0].promise
  gate.resolve('handoff')
  await Promise.all([serverRun, clientRun])

  expect(client.getQueryData(['x'])).toBe('handoff')
  expect(client.queryCache.getAll()[0].state.fetchStatus).toBe('idle')
  server.clear(); client.clear()
})

it('HydrationBoundary: new key -> child first render reads server data', () => {
  const server = new QueryClient()
  const client = new QueryClient()
  server.setQueryData(['x'], 'server')
  const fn = vi.fn(() => 'network')
  function View() {
    const result = useBaseQuery({ queryKey: ['x'], queryFn: fn, staleTime: Infinity })
    return <output>{result.data}</output>
  }

  const view = render(<QueryClientProvider client={client}>
    <HydrationBoundary state={dehydrate(server)}><View /></HydrationBoundary>
  </QueryClientProvider>)

  expect(view.getByText('server')).toBeTruthy()
  expect(fn).not.toHaveBeenCalled()
  view.unmount(); server.clear(); client.clear()
})
