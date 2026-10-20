import { useRef } from 'react'
import { act, cleanup, render } from '@testing-library/react'
import { IsRestoringProvider, QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { deferred } from '../01-server-state/deferred'

let client: QueryClient
beforeEach(() => {
  vi.useFakeTimers()
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity, staleTime: Infinity } } })
})
afterEach(() => { cleanup(); client.clear(); vi.clearAllTimers(); vi.useRealTimers() })

it('같은 Client의 두 컴포넌트는 한 요청을 공유하고 두 화면을 갱신한다', async () => {
  const gate = deferred<string>()
  const queryFn = vi.fn(() => gate.promise)
  function Page({ id }: { id: string }) {
    const { data } = useQuery({ queryKey: ['shared'], queryFn })
    return <output data-testid={id}>{data ?? 'pending'}</output>
  }
  const view = render(<QueryClientProvider client={client}><Page id="a" /><Page id="b" /></QueryClientProvider>)
  expect(queryFn).toHaveBeenCalledTimes(1)

  await act(async () => { gate.resolve('ready'); await gate.promise; await vi.advanceTimersByTimeAsync(0) })

  expect(view.getByTestId('a').textContent).toBe('ready')
  expect(view.getByTestId('b').textContent).toBe('ready')
  await act(async () => { client.setQueryData(['shared'], 'changed'); await vi.advanceTimersByTimeAsync(0) })
  expect(view.getByTestId('a').textContent).toBe('changed')
})

it('복원 중에는 pending과 idle로 남고 복원이 끝나면 구독과 요청을 시작한다', async () => {
  const gate = deferred<string>()
  const queryFn = vi.fn(() => gate.promise)
  function Page() {
    const result = useQuery({ queryKey: ['restore'], queryFn })
    return <output>{result.data ?? result.status + '/' + result.fetchStatus}</output>
  }
  const tree = (restoring: boolean) => <QueryClientProvider client={client}><IsRestoringProvider value={restoring}><Page /></IsRestoringProvider></QueryClientProvider>
  const view = render(tree(true))
  expect(view.container.textContent).toBe('pending/idle')
  expect(queryFn).not.toHaveBeenCalled()

  view.rerender(tree(false))

  expect(queryFn).toHaveBeenCalledTimes(1)
  await act(async () => { gate.resolve('restored'); await gate.promise; await vi.advanceTimersByTimeAsync(0) })
  expect(view.container.textContent).toBe('restored')
})

it('키가 바뀐 뒤 늦게 도착한 이전 응답은 현재 화면을 덮지 않는다', async () => {
  const old = deferred<string>()
  const current = deferred<string>()
  function Page({ id }: { id: number }) {
    const { data } = useQuery({ queryKey: ['item', id], queryFn: () => id === 1 ? old.promise : current.promise })
    return <output>{data ?? 'pending'}</output>
  }
  const tree = (id: number) => <QueryClientProvider client={client}><Page id={id} /></QueryClientProvider>
  const view = render(tree(1))
  view.rerender(tree(2))

  await act(async () => { current.resolve('second'); await current.promise; await vi.advanceTimersByTimeAsync(0) })
  await act(async () => { old.resolve('first'); await old.promise; await vi.advanceTimersByTimeAsync(0) })

  expect(view.container.textContent).toBe('second')
  expect(client.getQueryData(['item', 1])).toBe('first')
})

it('Observer 생성과 구독 사이의 캐시 갱신도 화면에 반영한다', async () => {
  function Page() {
    const { data } = useQuery({ queryKey: ['gap'], enabled: false, queryFn: () => 0 })
    const wrote = useRef(false)
    if (!wrote.current) {
      wrote.current = true
      client.setQueryData(['gap'], 1)
    }
    return <output>{data ?? 'empty'}</output>
  }

  const view = render(<QueryClientProvider client={client}><Page /></QueryClientProvider>)
  await act(() => vi.advanceTimersByTimeAsync(0))

  expect(view.container.textContent).toBe('1')
})
