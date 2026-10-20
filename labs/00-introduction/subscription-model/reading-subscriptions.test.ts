import { QueryClient, QueryObserver } from '@tanstack/query-core'
import { createFormControl } from 'react-hook-form'
import { describe, expect, it, vi } from 'vitest'
import { createStore } from 'zustand/vanilla'

describe('실제 라이브러리의 구독 경계', () => {
  it('Zustand는 알림 중 추가한 리스너도 같은 순회에서 호출한다', () => {
    const store = createStore(() => 0)
    const received: number[] = []
    const lateListener = (state: number) => received.push(state)
    store.subscribe(() => store.subscribe(lateListener))

    store.setState(1)

    expect(received).toEqual([1])
  })

  it('Zustand는 알림 중 차례 전에 해제한 리스너를 건너뛴다', () => {
    const store = createStore(() => 0)
    const removed = vi.fn()
    store.subscribe(() => unsubscribe())
    const unsubscribe = store.subscribe(removed)

    store.setState(1)

    expect(removed).not.toHaveBeenCalled()
  })

  it('React Hook Form은 구독 중 값 변경을 알리고 해제 뒤에는 알리지 않는다', () => {
    const form = createFormControl({ defaultValues: { count: 0 } })
    const received: number[] = []
    const unsubscribe = form.subscribe({
      formState: { values: true },
      callback: ({ values }) => received.push(values.count),
    })

    form.setValue('count', 1)
    unsubscribe()
    form.setValue('count', 2)

    expect(received).toEqual([1])
    expect(form.getValues('count')).toBe(2)
  })

  it('QueryObserver는 캐시 변경을 알리고 해제 뒤에는 결과를 보내지 않는다', () => {
    const client = new QueryClient({
      defaultOptions: { queries: { gcTime: Infinity } },
    })
    const queryKey = ['subscription-count']
    client.setQueryData(queryKey, 0)
    const observer = new QueryObserver<number>(client, {
      queryKey,
      enabled: false,
    })
    const received: Array<number | undefined> = []
    const unsubscribe = observer.subscribe((result) => received.push(result.data))

    try {
      client.setQueryData(queryKey, 1)
      unsubscribe()
      client.setQueryData(queryKey, 2)

      expect(received).toEqual([1])
      expect(client.getQueryData(queryKey)).toBe(2)
    } finally {
      observer.destroy()
      client.clear()
    }
  })
})
