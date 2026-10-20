import { Component, Suspense } from 'react'
import type { ReactNode } from 'react'
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { QueryClient, QueryClientProvider, QueryErrorResetBoundary, QueryObserver, useSuspenseQuery } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { deferred } from '../01-server-state/deferred'

class ErrorBoundary extends Component<{ children: ReactNode; reset: () => void }, { error: Error | null }> {
  state: { error: Error | null } = { error: null }
  static getDerivedStateFromError(error: Error) { return { error } }
  render() {
    if (this.state.error) {
      return <button onClick={() => { this.props.reset(); this.setState({ error: null }) }}>retry</button>
    }
    return this.props.children
  }
}

let client: QueryClient
beforeEach(() => {
  vi.useFakeTimers()
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity, staleTime: Infinity } } })
})
afterEach(() => { cleanup(); client.clear(); vi.restoreAllMocks(); vi.clearAllTimers(); vi.useRealTimers() })

it('Suspense는 데이터 없는 동안 fallback을 표시하고 같은 요청의 완료로 렌더를 재개한다', async () => {
  const gate = deferred<string>()
  const queryFn = vi.fn(() => gate.promise)
  function Page() {
    const { data } = useSuspenseQuery({ queryKey: ['suspense'], queryFn })
    return <output>{data}</output>
  }
  const view = render(<QueryClientProvider client={client}><Suspense fallback="waiting"><Page /></Suspense></QueryClientProvider>)
  expect(view.container.textContent).toBe('waiting')

  await act(async () => { gate.resolve('ready'); await gate.promise; await vi.advanceTimersByTimeAsync(0) })

  expect(view.container.textContent).toBe('ready')
  expect(queryFn).toHaveBeenCalledTimes(1)
})

it('Query reset과 오류 UI reset을 함께 실행하면 실패한 Suspense 요청을 다시 시도한다', async () => {
  const expectedConsole = vi.spyOn(console, 'error').mockImplementation(() => {})
  const gate = deferred<string>()
  const queryFn = vi.fn<() => Promise<string>>().mockImplementationOnce(() => gate.promise).mockResolvedValue('ready')
  function Page() {
    const { data } = useSuspenseQuery({ queryKey: ['retry-suspense'], queryFn })
    return <output>{data}</output>
  }
  const view = render(<QueryClientProvider client={client}><QueryErrorResetBoundary>{({ reset }) => <ErrorBoundary reset={reset}><Suspense fallback="waiting"><Page /></Suspense></ErrorBoundary>}</QueryErrorResetBoundary></QueryClientProvider>)
  await act(async () => { gate.reject(new Error('expected')); await gate.promise.catch(() => {}); await vi.advanceTimersByTimeAsync(0) })
  expect(view.getByRole('button', { name: 'retry' })).toBeTruthy()
  expect(queryFn).toHaveBeenCalledTimes(1)
  expect(expectedConsole).toHaveBeenCalled()

  fireEvent.click(view.getByRole('button', { name: 'retry' }))
  await act(() => vi.advanceTimersByTimeAsync(0))

  expect(view.container.textContent).toBe('ready')
  expect(queryFn).toHaveBeenCalledTimes(2)
  expectedConsole.mockRestore()
})

it('데이터 있는 백그라운드 실패는 Suspense fallback 대신 기존 데이터와 오류 결과를 유지한다', async () => {
  client.setQueryData(['background'], 'old')
  const error = new Error('background')
  const queryFn = () => Promise.reject(error)
  function Page() {
    const { data, isError } = useSuspenseQuery({ queryKey: ['background'], queryFn })
    return <output>{data + '/' + isError}</output>
  }
  const view = render(<QueryClientProvider client={client}><Suspense fallback="waiting"><Page /></Suspense></QueryClientProvider>)

  await act(async () => {
    await expect(client.refetchQueries({ queryKey: ['background'] }, { throwOnError: true })).rejects.toBe(error)
    await vi.advanceTimersByTimeAsync(0)
  })

  expect(view.container.textContent).toBe('old/true')
})

it('짧은 Suspense 시간 옵션도 빠른 재마운트에서는 요청과 GC를 반복하지 않는다', async () => {
  const gate = deferred<string>()
  const queryFn = vi.fn(() => gate.promise)
  function Page() {
    const { data } = useSuspenseQuery({ queryKey: ['timers'], queryFn, staleTime: 0, gcTime: 0 })
    return <output>{data}</output>
  }
  const tree = <QueryClientProvider client={client}><Suspense fallback="waiting"><Page /></Suspense></QueryClientProvider>
  const first = render(tree)
  await act(async () => { gate.resolve('ready'); await gate.promise; await vi.advanceTimersByTimeAsync(0) })
  first.unmount()

  await vi.advanceTimersByTimeAsync(500)
  const second = render(tree)

  expect(second.container.textContent).toBe('ready')
  expect(queryFn).toHaveBeenCalledTimes(1)
  expect(client.getQueryCache().find({ queryKey: ['timers'] })?.gcTime).toBe(1000)
})

it('fetchOptimistic은 요청이 끝나기 전에 캐시에 데이터가 생겨도 완료할 수 있다', async () => {
  const gate = deferred<number>()
  const observer = new QueryObserver(client, { queryKey: ['early'], queryFn: () => gate.promise })
  const pending = observer.fetchOptimistic(observer.options)

  client.setQueryData(['early'], 7)

  expect((await pending).data).toBe(7)
  expect(client.getQueryState(['early'])?.fetchStatus).toBe('fetching')
  const fetching = client.getQueryCache().find({ queryKey: ['early'] })?.promise
  gate.resolve(8)
  await fetching
  observer.destroy()
})
