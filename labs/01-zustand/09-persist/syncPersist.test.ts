import { afterEach, expect, it, vi } from 'vitest'
import { createJSONStorage, persist } from 'zustand/middleware'
import type { StateStorage } from 'zustand/middleware'
import { createStore } from 'zustand/vanilla'
import type { StateCreator } from 'zustand/vanilla'

type Counter = { count: number; transient: string; increment: () => void }
const initialize: StateCreator<Counter> = (set) => ({
  count: 0,
  transient: 'fresh',
  increment: () => set((state) => ({ count: state.count + 1 })),
})

function createCounter(name: string) {
  return createStore(persist(initialize, {
    name,
    storage: createJSONStorage(() => localStorage),
    partialize: (state) => ({ count: state.count }),
  }))
}

afterEach(() => { localStorage.clear(); vi.restoreAllMocks() })

it('빈 동기 저장소로 만들면 복원은 끝나지만 초기 상태를 저장하지 않는다', () => {
  const store = createCounter('counter')

  expect(store.getState().count).toBe(0)
  expect(store.persist.hasHydrated()).toBe(true)
  expect(localStorage.getItem('counter')).toBeNull()
})

it('동기 복원은 저장한 숫자를 되살리면서 초기 액션과 일시 필드를 남긴다', () => {
  localStorage.setItem('counter', JSON.stringify({ state: { count: 4 }, version: 0 }))

  const store = createCounter('counter')

  expect(store.getState().count).toBe(4)
  expect(store.getState().transient).toBe('fresh')
  expect(typeof store.getState().increment).toBe('function')
  expect(store.getInitialState().count).toBe(0)
})

it('액션과 외부 setState는 모두 partialize한 표현을 저장한다', () => {
  const store = createCounter('counter')

  store.getState().increment()
  expect(JSON.parse(localStorage.getItem('counter') ?? 'null')).toEqual({
    state: { count: 1 }, version: 0,
  })
  store.setState({ count: 5, transient: 'temporary' })

  expect(JSON.parse(localStorage.getItem('counter') ?? 'null')).toEqual({
    state: { count: 5 }, version: 0,
  })
  expect(createCounter('counter').getState().count).toBe(5)
})

it('partialize는 저장값을 비교하지 않으므로 제외한 필드만 바뀌어도 다시 쓴다', () => {
  const setItem = vi.fn()
  const storage: StateStorage = { getItem: () => null, setItem, removeItem: () => {} }
  const store = createStore(persist(initialize, {
    name: 'counter', storage: createJSONStorage(() => storage),
    partialize: (state) => ({ count: state.count }),
  }))

  store.setState({ transient: 'changed' })
  store.setState(store.getState())

  expect(setItem.mock.calls).toEqual([
    ['counter', JSON.stringify({ state: { count: 0 }, version: 0 })],
    ['counter', JSON.stringify({ state: { count: 0 }, version: 0 })],
  ])
})

it('버전이 다르면 migrate의 결과를 새 버전으로 다시 저장한다', () => {
  localStorage.setItem('counter', JSON.stringify({ state: { oldCount: 2 }, version: 1 }))
  const migrate = vi.fn((value: unknown, version: number) => {
    if (version !== 1 || typeof value !== 'object' || value === null
      || !('oldCount' in value) || typeof value.oldCount !== 'number') {
      throw new Error('Invalid legacy count')
    }
    return { count: value.oldCount + 10 }
  })

  const store = createStore(persist(() => ({ count: 0 }), {
    name: 'counter', version: 2, migrate,
    storage: createJSONStorage(() => localStorage),
  }))

  expect(store.getState().count).toBe(12)
  expect(migrate).toHaveBeenCalledWith({ oldCount: 2 }, 1)
  expect(JSON.parse(localStorage.getItem('counter') ?? 'null')).toEqual({
    state: { count: 12 }, version: 2,
  })
})

it('버전이 다른데 migrate가 없으면 저장값을 무시하고 오류를 기록한다', () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  localStorage.setItem('counter', JSON.stringify({ state: { count: 9 }, version: 1 }))

  const store = createCounter('counter')

  expect(store.getState().count).toBe(0)
  expect(error).toHaveBeenCalledTimes(1)
})

it('저장 데이터에 숫자 버전이 없으면 migrate 없이 병합한다', () => {
  localStorage.setItem('counter', JSON.stringify({ state: { count: 8 } }))
  const migrate = vi.fn(() => ({ count: 99 }))

  const store = createStore(persist(() => ({ count: 0 }), {
    name: 'counter', version: 2, migrate,
    storage: createJSONStorage(() => localStorage),
  }))

  expect(store.getState().count).toBe(8)
  expect(migrate).not.toHaveBeenCalled()
})

it('기본 merge는 저장된 중첩 객체를 현재 중첩 기본값 위에 깊게 합치지 않는다', () => {
  localStorage.setItem('nested', JSON.stringify({ state: { profile: { name: 'Lin' } }, version: 0 }))

  const store = createStore(persist(() => ({ profile: { name: 'Ada', role: 'reader' } }), {
    name: 'nested', storage: createJSONStorage(() => localStorage),
  }))

  expect(store.getState().profile).toEqual({ name: 'Lin' })
})

it('JSON 문법이 올바르다는 사실만으로 저장된 필드 타입이 검증되지는 않는다', () => {
  localStorage.setItem('counter', JSON.stringify({ state: { count: 'wrong' }, version: 0 }))

  const store = createCounter('counter')

  expect(store.getState().count).toBe('wrong')
})

it('createJSONStorage는 저장소를 얻는 함수가 던지면 undefined를 반환한다', () => {
  const storage = createJSONStorage(() => { throw new Error('unavailable') })

  expect(storage).toBeUndefined()
})

it('복원 중 JSON 파싱이 실패하면 후속 콜백에 오류가 전달된다', () => {
  const after = vi.fn()
  localStorage.setItem('counter', '{')

  const store = createStore(persist(() => ({ count: 0 }), {
    name: 'counter', storage: createJSONStorage(() => localStorage),
    onRehydrateStorage: () => after,
  }))

  expect(after).toHaveBeenCalledWith(undefined, expect.any(SyntaxError))
  expect(store.persist.hasHydrated()).toBe(false)
  expect(store.getState().count).toBe(0)
})

it('일반 저장 쓰기가 실패해도 먼저 반영한 메모리 갱신은 롤백되지 않는다', () => {
  const failure = new Error('write failed')
  const storage: StateStorage = {
    getItem: () => null, setItem: () => { throw failure }, removeItem: () => {},
  }
  const store = createStore(persist(() => ({ count: 0 }), {
    name: 'counter', storage: createJSONStorage(() => storage),
  }))

  expect(() => store.setState({ count: 1 })).toThrow(failure)

  expect(store.getState().count).toBe(1)
})

it('migrate가 Promise를 반환하면 복원 완료를 기다린 뒤 그 결과를 적용한다', async () => {
  localStorage.setItem('counter', JSON.stringify({ state: { count: 1 }, version: 1 }))
  const store = createStore(persist(() => ({ count: 0 }), {
    name: 'counter', version: 2, skipHydration: true,
    storage: createJSONStorage(() => localStorage),
    migrate: () => Promise.resolve({ count: 6 }),
  }))

  const hydration = store.persist.rehydrate()
  expect(store.persist.hasHydrated()).toBe(false)
  await hydration

  expect(store.getState().count).toBe(6)
  expect(store.persist.hasHydrated()).toBe(true)
})
