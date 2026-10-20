import { act, cleanup, render, screen } from '@testing-library/react'
import { hydrateRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { createJSONStorage, persist, unstable_ssrSafe } from 'zustand/middleware'
import { createStore } from 'zustand/vanilla'
import { createControlledStorage, deferred } from './controlledStorage'
import { CounterSnapshot, createPersistedCounter, HydratedCounter } from './HydratedCounter'

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.restoreAllMocks()
})

it('비동기 읽기가 끝나기 전에는 초기값을 보여 주고 완료 신호 뒤 복원값을 보여 준다', async () => {
  const controlled = createControlledStorage()
  const store = createPersistedCounter(controlled.storage, 0, false)
  const finished = deferred<void>()
  const unsubscribe = store.persist.onFinishHydration(() => finished.resolve())
  render(<CounterSnapshot store={store} />)
  expect(store.persist.hasHydrated()).toBe(false)
  expect(screen.getByText('count:0')).toBeDefined()

  await act(async () => {
    controlled.reads[0].resolve(JSON.stringify({ state: { count: 7 }, version: 0 }))
    await finished.promise
  })

  expect(store.persist.hasHydrated()).toBe(true)
  expect(screen.getByText('count:7')).toBeDefined()
  expect(store.getInitialState().count).toBe(0)
  unsubscribe()
})

it('수동 복원은 시작 이벤트와 전후 콜백을 거쳐 완료 이벤트를 알린다', async () => {
  const controlled = createControlledStorage()
  const events: string[] = []
  const store = createStore(persist(() => ({ count: 0 }), {
    name: 'counter', skipHydration: true,
    storage: createJSONStorage<{ count: number }>(() => controlled.storage),
    onRehydrateStorage: (state) => {
      events.push(`before:${state.count}`)
      return (next, error) => events.push(error ? 'error' : `after:${next?.count}`)
    },
  }))
  const stopStart = store.persist.onHydrate((state) => events.push(`start:${state.count}`))
  const stopFinish = store.persist.onFinishHydration((state) => events.push(`finish:${state.count}`))
  expect(controlled.reads).toHaveLength(0)

  const hydration = store.persist.rehydrate()
  expect(store.persist.hasHydrated()).toBe(false)
  controlled.reads[0].resolve(JSON.stringify({ state: { count: 4 }, version: 0 }))
  await hydration

  expect(events).toEqual(['start:0', 'before:0', 'after:4', 'finish:4'])
  expect(store.persist.hasHydrated()).toBe(true)
  stopStart()
  stopFinish()
})

it('비동기 읽기가 실패하면 오류 콜백만 받고 성공 완료 이벤트는 받지 않는다', async () => {
  const controlled = createControlledStorage()
  const after = vi.fn()
  const finish = vi.fn()
  const store = createStore(persist(() => ({ count: 0 }), {
    name: 'counter', skipHydration: true,
    storage: createJSONStorage<{ count: number }>(() => controlled.storage),
    onRehydrateStorage: () => after,
  }))
  store.persist.onFinishHydration(finish)
  const error = new Error('read failed')

  const hydration = store.persist.rehydrate()
  controlled.reads[0].reject(error)
  await hydration

  expect(after).toHaveBeenCalledWith(undefined, error)
  expect(finish).not.toHaveBeenCalled()
  expect(store.persist.hasHydrated()).toBe(false)
  expect(store.getState().count).toBe(0)
})

it('먼저 시작한 읽기가 나중에 끝나도 더 최근 복원 결과를 덮지 않는다', async () => {
  const controlled = createControlledStorage()
  const store = createPersistedCounter(controlled.storage)

  const first = store.persist.rehydrate()
  const second = store.persist.rehydrate()
  controlled.reads[1].resolve(JSON.stringify({ state: { count: 2 }, version: 0 }))
  await second
  controlled.reads[0].resolve(JSON.stringify({ state: { count: 1 }, version: 0 }))
  await first

  expect(store.getState().count).toBe(2)
})

it('현재 복원값이 달라도 서버와 브라우저의 초기 스냅샷이 같으면 정상 연결된다', async () => {
  const emptyStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} }
  const serverStore = createPersistedCounter(emptyStorage, 0, false)
  localStorage.setItem('counter', JSON.stringify({ state: { count: 9 }, version: 0 }))
  const clientStore = createPersistedCounter(localStorage, 0, false)
  const container = document.createElement('div')
  document.body.appendChild(container)
  container.innerHTML = renderToString(<CounterSnapshot store={serverStore} />)
  const recoverable = vi.fn()
  expect(container.textContent).toBe('count:0')
  expect(clientStore.getState().count).toBe(9)
  let root: ReturnType<typeof hydrateRoot> | undefined

  await act(async () => {
    root = hydrateRoot(container, <CounterSnapshot store={clientStore} />, {
      onRecoverableError: recoverable,
    })
  })

  expect(recoverable).not.toHaveBeenCalled()
  expect(container.textContent).toBe('count:9')
  await act(async () => { root?.unmount() })
  container.remove()
})

it('서버와 브라우저의 초기 스냅샷이 다르면 리액트가 불일치를 보고한다', async () => {
  const emptyStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} }
  const serverStore = createPersistedCounter(emptyStorage, 0)
  const clientStore = createPersistedCounter(emptyStorage, 1)
  const container = document.createElement('div')
  document.body.appendChild(container)
  container.innerHTML = renderToString(<CounterSnapshot store={serverStore} />)
  const recoverable = vi.fn()
  let root: ReturnType<typeof hydrateRoot> | undefined

  await act(async () => {
    root = hydrateRoot(container, <CounterSnapshot store={clientStore} />, {
      onRecoverableError: recoverable,
    })
  })

  expect(recoverable).toHaveBeenCalled()
  expect(container.textContent).toBe('count:1')
  await act(async () => { root?.unmount() })
  container.remove()
})

it('자동 복원을 생략하면 같은 fallback으로 연결한 뒤 이펙트에서 복원할 수 있다', async () => {
  const controlled = createControlledStorage()
  const serverStore = createPersistedCounter(controlled.storage)
  const clientStore = createPersistedCounter(controlled.storage)
  const finished = deferred<void>()
  clientStore.persist.onFinishHydration(() => finished.resolve())
  const container = document.createElement('div')
  document.body.appendChild(container)
  container.innerHTML = renderToString(<HydratedCounter store={serverStore} />)
  const recoverable = vi.fn()
  let root: ReturnType<typeof hydrateRoot> | undefined
  expect(container.textContent).toBe('restoring')
  expect(controlled.reads).toHaveLength(0)

  await act(async () => {
    root = hydrateRoot(container, <HydratedCounter store={clientStore} />, {
      onRecoverableError: recoverable,
    })
  })
  expect(controlled.reads).toHaveLength(1)
  expect(container.textContent).toBe('restoring')
  await act(async () => {
    controlled.reads[0].resolve(JSON.stringify({ state: { count: 5 }, version: 0 }))
    await finished.promise
  })

  expect(container.textContent).toBe('count:5')
  expect(recoverable).not.toHaveBeenCalled()
  await act(async () => { root?.unmount() })
  container.remove()
})

it('실험적 ssrSafe의 서버 모드는 액션과 외부 갱신을 모두 막는다', () => {
  const store = createStore<{ count: number; increment: () => void }>()(
    unstable_ssrSafe((set) => ({
      count: 0, increment: () => set({ count: 1 }),
    }), true),
  )

  expect(() => store.getState().increment()).toThrow('Cannot set state of Zustand store in SSR')
  expect(() => store.setState({ count: 2 })).toThrow('Cannot set state of Zustand store in SSR')
  expect(store.getState().count).toBe(0)
})

it('clearStorage는 진행 중인 복원을 무효화하지만 메모리 상태를 지우지 않는다', async () => {
  const controlled = createControlledStorage()
  const store = createPersistedCounter(controlled.storage)
  const finish = vi.fn()
  store.persist.onFinishHydration(finish)
  const hydration = store.persist.rehydrate()
  store.setState({ count: 9 })

  store.persist.clearStorage()
  controlled.reads[0].resolve(JSON.stringify({ state: { count: 1 }, version: 0 }))
  await hydration

  expect(store.getState().count).toBe(9)
  expect(controlled.removals).toEqual(['counter'])
  expect(finish).not.toHaveBeenCalled()
})

it('복원을 하나만 진행해도 기본 merge는 대기 중 사용자 값을 저장값으로 덮을 수 있다', async () => {
  const controlled = createControlledStorage()
  const store = createPersistedCounter(controlled.storage)
  const hydration = store.persist.rehydrate()

  store.setState({ count: 100 })
  controlled.reads[0].resolve(JSON.stringify({ state: { count: 42 }, version: 0 }))
  await hydration

  expect(store.getState().count).toBe(42)
})

it('동기 복원 후속 콜백이 액션을 실행하면 그 최신 상태가 생성 결과로 남는다', () => {
  type Counter = { count: number; increment: () => void }
  localStorage.setItem('counter', JSON.stringify({ state: { count: 4 }, version: 0 }))

  const store = createStore<Counter>()(persist((set) => ({
    count: 0, increment: () => set((state) => ({ count: state.count + 1 })),
  }), {
    name: 'counter', storage: createJSONStorage(() => localStorage),
    onRehydrateStorage: () => (state) => state?.increment(),
  }))

  expect(store.getState().count).toBe(5)
  expect(store.persist.hasHydrated()).toBe(true)
})

it('복원 이벤트의 해제 함수를 호출하면 다음 복원에서는 콜백을 받지 않는다', async () => {
  const storage = { getItem: () => null, setItem: () => {}, removeItem: () => {} }
  const store = createPersistedCounter(storage)
  const start = vi.fn()
  const finish = vi.fn()
  const stopStart = store.persist.onHydrate(start)
  const stopFinish = store.persist.onFinishHydration(finish)
  stopStart()
  stopFinish()

  await store.persist.rehydrate()

  expect(start).not.toHaveBeenCalled()
  expect(finish).not.toHaveBeenCalled()
  expect(store.persist.hasHydrated()).toBe(true)
})

it('ssrSafe의 서버 모드를 끄면 정상적인 상태 갱신을 그대로 허용한다', () => {
  const store = createStore<{ count: number }>()(
    unstable_ssrSafe(() => ({ count: 0 }), false),
  )

  store.setState({ count: 1 })

  expect(store.getState().count).toBe(1)
})
