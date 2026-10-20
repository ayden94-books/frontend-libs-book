import { act, cleanup, render } from '@testing-library/react'
import { HydrationBoundary, InfiniteQueryObserver, QueryClient, QueryClientProvider, dehydrate, hydrate, useQuery } from '@tanstack/react-query'
import type { DehydratedState, InfiniteData } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { deferred } from '../01-server-state/deferred'

let server: QueryClient
let client: QueryClient
beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(1000)
  const options = { defaultOptions: { queries: { retry: false, gcTime: Infinity, staleTime: Infinity } } }
  server = new QueryClient(options)
  client = new QueryClient(options)
})
afterEach(() => { cleanup(); server.clear(); client.clear(); vi.clearAllTimers(); vi.useRealTimers() })

it('기본 탈수 결과는 성공 Query만 포함하고 JSON 왕복 뒤 갱신 시각을 유지한다', async () => {
  server.setQueryData(['success'], { value: 1 }, { updatedAt: 100 })
  const failure = new Error('expected')
  await expect(server.fetchQuery({ queryKey: ['error'], queryFn: () => Promise.reject(failure) })).rejects.toBe(failure)
  server.getQueryCache().build(server, { queryKey: ['pending'] })

  const snapshot: DehydratedState = JSON.parse(JSON.stringify(dehydrate(server)))
  hydrate(client, snapshot)

  expect(snapshot.queries.map((query) => query.queryKey)).toEqual([['success']])
  expect(client.getQueryState(['success'])).toMatchObject({ data: { value: 1 }, dataUpdatedAt: 100, fetchStatus: 'idle' })
})

it('기존 Query는 더 오래되거나 같은 시각의 복원을 무시하고 새 기록만 병합한다', () => {
  client.setQueryData(['same'], 'local', { updatedAt: 20 })
  const query = client.getQueryCache().find({ queryKey: ['same'] })
  server.setQueryData(['same'], 'older', { updatedAt: 10 })
  hydrate(client, dehydrate(server))
  expect(client.getQueryData(['same'])).toBe('local')
  server.setQueryData(['same'], 'equal', { updatedAt: 20 })
  hydrate(client, dehydrate(server))
  expect(client.getQueryData(['same'])).toBe('local')

  server.setQueryData(['same'], 'newer', { updatedAt: 30 })
  hydrate(client, dehydrate(server))

  expect(client.getQueryData(['same'])).toBe('newer')
  expect(client.getQueryCache().find({ queryKey: ['same'] })).toBe(query)
})

it('새 Query는 서버의 fetching 기록을 복사하지 않고 idle로 복원된다', async () => {
  const gate = deferred<string>()
  server.setQueryData(['new'], 'cached')
  const pending = server.fetchQuery({ queryKey: ['new'], queryFn: () => gate.promise, staleTime: 0 })
  expect(server.getQueryState(['new'])?.fetchStatus).toBe('fetching')

  hydrate(client, dehydrate(server))

  expect(client.getQueryState(['new'])).toMatchObject({ data: 'cached', fetchStatus: 'idle' })
  gate.resolve('done')
  await pending
})

it('기존 Query에 새 데이터를 복원해도 실제 진행 중 요청은 fetching을 유지한다', async () => {
  const gate = deferred<string>()
  client.setQueryData(['existing'], 'old', { updatedAt: 10 })
  const pending = client.fetchQuery({ queryKey: ['existing'], queryFn: () => gate.promise, staleTime: 0 })
  server.setQueryData(['existing'], 'incoming', { updatedAt: 20 })

  hydrate(client, dehydrate(server))

  expect(client.getQueryState(['existing'])).toMatchObject({ data: 'incoming', fetchStatus: 'fetching' })
  gate.resolve('network')
  await pending
  expect(client.getQueryState(['existing'])).toMatchObject({ data: 'network', fetchStatus: 'idle' })
})

it('pending 프로미스 복원은 클라이언트 요청 함수 없이 서버 작업을 이어받는다', async () => {
  const gate = deferred<string>()
  const serverPending = server.fetchQuery({ queryKey: ['pending'], queryFn: () => gate.promise })
  const clientFn = vi.fn(async () => 'duplicate')
  client.setQueryDefaults(['pending'], { queryFn: clientFn })
  const completed = deferred<unknown>()
  const unsubscribe = client.getQueryCache().subscribe((event) => {
    if (event.type === 'updated' && event.action.type === 'success') completed.resolve(event.query.state.data)
  })
  const snapshot = dehydrate(server, { shouldDehydrateQuery: () => true })

  hydrate(client, snapshot)
  gate.resolve('server work')

  await serverPending
  await expect(completed.promise).resolves.toBe('server work')
  expect(clientFn).not.toHaveBeenCalled()
  unsubscribe()
})

it('HydrationBoundary는 새 키를 첫 렌더에 넣고 기존 키는 커밋 뒤 갱신한다', async () => {
  server.setQueryData(['new'], 'server-new', { updatedAt: 20 })
  server.setQueryData(['existing'], 'server-latest', { updatedAt: 20 })
  client.setQueryData(['existing'], 'local-old', { updatedAt: 10 })
  const seen: Array<[string | undefined, string | undefined]> = []
  function Page() {
    const first = useQuery({ queryKey: ['new'], queryFn: async () => 'unexpected' })
    const second = useQuery({ queryKey: ['existing'], queryFn: async () => 'unexpected' })
    seen.push([first.data, second.data])
    return <output>{first.data + '/' + second.data}</output>
  }

  const view = render(<QueryClientProvider client={client}><HydrationBoundary state={dehydrate(server)}><Page /></HydrationBoundary></QueryClientProvider>)
  await act(() => vi.advanceTimersByTimeAsync(0))

  expect(seen[0]).toEqual(['server-new', 'local-old'])
  expect(view.container.textContent).toBe('server-new/server-latest')
})

it('무한 쿼리 복원은 페이지 쌍과 queryType을 보존한다', async () => {
  const observer = new InfiniteQueryObserver<number, Error, InfiniteData<number>, string[], number>(server, {
    queryKey: ['pages'], initialPageParam: 0,
    queryFn: async ({ pageParam }) => pageParam, getNextPageParam: (last) => last + 1,
  })
  await observer.refetch()
  await observer.fetchNextPage()

  hydrate(client, dehydrate(server))

  expect(client.getQueryData(['pages'])).toEqual({ pages: [0, 1], pageParams: [0, 1] })
  expect(client.getQueryCache().find({ queryKey: ['pages'] })?.queryType).toBe('infinite')
  observer.destroy()
})
