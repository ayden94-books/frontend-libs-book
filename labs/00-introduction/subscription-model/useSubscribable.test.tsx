import { StrictMode, useLayoutEffect } from 'react'
import type { ReactNode } from 'react'
import { hydrateRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSubscribable } from './createSubscribable'
import type { Listener, Subscribable } from './createSubscribable'
import { useNaiveSubscribable } from './useNaiveSubscribable'
import { useSubscribable } from './useSubscribable'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

type CounterProps = {
  store: Subscribable<number>
  useValue: typeof useSubscribable
}

function Counter({ store, useValue }: CounterProps) {
  const count = useValue(store)
  return <output aria-label="count">{count}</output>
}

type UpdateBeforeSubscriptionProps = {
  store: Subscribable<number>
  children: ReactNode
}

function UpdateBeforeSubscription({
  store,
  children,
}: UpdateBeforeSubscriptionProps) {
  useLayoutEffect(() => {
    store.set(1)
  }, [store])

  return children
}

describe.each([
  { name: 'useNaiveSubscribable', useValue: useNaiveSubscribable },
  { name: 'useSubscribable', useValue: useSubscribable },
])('$name', ({ useValue }) => {
  it('구독 뒤 값을 변경하면 컴포넌트의 출력이 갱신된다', () => {
    const store = createSubscribable(0)
    render(<Counter store={store} useValue={useValue} />)
    expect(screen.getByLabelText('count').textContent).toBe('0')

    act(() => store.set(1))

    expect(screen.getByLabelText('count').textContent).toBe('1')
  })

  it('StrictMode에서 언마운트하면 실제 구독을 모두 해제한다', () => {
    const store = createSubscribable(0)
    const notify = vi.fn()
    const cleanups: ReturnType<typeof vi.fn>[] = []
    const tracked: Subscribable<number> = {
      ...store,
      subscribe(listener: Listener) {
        const unsubscribe = store.subscribe(() => {
          notify()
          listener()
        })
        const dispose = vi.fn(unsubscribe)
        cleanups.push(dispose)
        return dispose
      },
    }
    const view = render(
      <StrictMode>
        <Counter store={tracked} useValue={useValue} />
      </StrictMode>,
    )
    act(() => store.set(1))
    expect(notify).toHaveBeenCalledTimes(1)

    view.unmount()
    act(() => store.set(2))

    expect(cleanups.length).toBeGreaterThan(0)
    for (const dispose of cleanups) {
      expect(dispose).toHaveBeenCalledTimes(1)
    }
    expect(notify).toHaveBeenCalledTimes(1)
  })

  it('함수를 값으로 저장해도 updater로 실행하지 않는다', () => {
    const initial = vi.fn(() => 'initial')
    const next = vi.fn(() => 'next')
    const store = createSubscribable(initial)
    function FunctionValue() {
      const callback = useValue(store)
      return <output aria-label="function">{callback === next ? 'next' : 'initial'}</output>
    }
    render(<FunctionValue />)

    act(() => store.set(next))

    expect(screen.getByLabelText('function').textContent).toBe('next')
    expect(initial).not.toHaveBeenCalled()
    expect(next).not.toHaveBeenCalled()
  })
})

describe('읽기와 구독 사이의 변경', () => {
  it('useNaiveSubscribable: layout effect의 변경을 놓쳐 이전 값을 표시한다', () => {
    const store = createSubscribable(0)

    render(
      <UpdateBeforeSubscription store={store}>
        <Counter store={store} useValue={useNaiveSubscribable} />
      </UpdateBeforeSubscription>,
    )

    expect(store.getSnapshot()).toBe(1)
    expect(screen.getByLabelText('count').textContent).toBe('0')
  })

  it('useSubscribable: layout effect의 변경도 재확인하여 현재 값을 표시한다', () => {
    const store = createSubscribable(0)

    render(
      <UpdateBeforeSubscription store={store}>
        <Counter store={store} useValue={useSubscribable} />
      </UpdateBeforeSubscription>,
    )

    expect(store.getSnapshot()).toBe(1)
    expect(screen.getByLabelText('count').textContent).toBe('1')
  })
})

describe('useSubscribable', () => {
  it('저장소가 교체되면 새 값을 읽고 이전 저장소의 구독을 해제한다', () => {
    const first = createSubscribable(0)
    const second = createSubscribable(10)
    const unsubscribe = vi.fn()
    const trackedFirst: Subscribable<number> = {
      ...first,
      subscribe(listener) {
        const dispose = first.subscribe(listener)
        return () => {
          unsubscribe()
          dispose()
        }
      },
    }
    const view = render(<Counter store={trackedFirst} useValue={useSubscribable} />)

    view.rerender(<Counter store={second} useValue={useSubscribable} />)
    act(() => first.set(99))

    expect(unsubscribe).toHaveBeenCalledTimes(1)
    expect(screen.getByLabelText('count').textContent).toBe('10')
  })

  it('서버 렌더링은 현재 값 대신 초기 서버 스냅샷을 읽는다', () => {
    const store = createSubscribable(0)
    store.set(1)

    const html = renderToString(<Counter store={store} useValue={useSubscribable} />)

    expect(html).toContain('>0</output>')
  })

  it('hydration: 같은 서버 스냅샷으로 연결한 뒤 현재 값으로 갱신한다', async () => {
    const serverStore = createSubscribable(0)
    const clientStore = createSubscribable(0)
    clientStore.set(1)
    const container = document.createElement('div')
    container.innerHTML = renderToString(
      <Counter store={serverStore} useValue={useSubscribable} />,
    )
    document.body.append(container)
    const onRecoverableError = vi.fn()
    let root: ReturnType<typeof hydrateRoot> | undefined

    try {
      await act(async () => {
        root = hydrateRoot(
          container,
          <Counter store={clientStore} useValue={useSubscribable} />,
          { onRecoverableError },
        )
      })

      expect(container.querySelector('output')?.textContent).toBe('1')
      expect(onRecoverableError).not.toHaveBeenCalled()
    } finally {
      await act(async () => root?.unmount())
      container.remove()
    }
  })
})
