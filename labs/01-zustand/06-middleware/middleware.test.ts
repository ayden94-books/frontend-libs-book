import { expect, it } from 'vitest'
import { createStore } from '../02-vanilla/createStore'
import type { Creator } from '../02-vanilla/createStore'
import { createHistory, logger } from './middleware'
import type { LogEntry } from './middleware'

type Counter = { count: number; increment: () => void }
const counter: Creator<Counter> = (set) => ({
  count: 0,
  increment: () => set((state) => ({ count: state.count + 1 })),
})

it('logger: action and external setState -> both routes record before and after', () => {
  const entries: LogEntry<Counter>[] = []
  const store = createStore(logger(counter, (entry) => entries.push(entry)))

  store.getState().increment()
  store.setState({ count: 2 })

  expect(entries.map(({ phase, state }) => [phase, state.count])).toEqual([
    ['before', 0], ['after', 1], ['before', 1], ['after', 2],
  ])
})

it('logger composition: outer A and inner B -> set traverses B then A and returns A then B', () => {
  const entries: LogEntry<Counter>[] = []
  const write = (entry: LogEntry<Counter>) => entries.push(entry)
  const store = createStore(logger(logger(counter, write, 'B'), write, 'A'))

  store.getState().increment()

  expect(entries.map(({ name, phase }) => `${name}:${phase}`)).toEqual([
    'B:before', 'A:before', 'A:after', 'B:after',
  ])
})

it('history: action and external updates -> undo restores whole snapshots without recording itself', () => {
  const history = createHistory<Counter>()
  const store = createStore(history.middleware(counter))
  const initial = store.getInitialState()
  store.getState().increment()
  store.setState({ count: 4 })

  expect(history.undo()).toBe(true)
  expect(store.getState().count).toBe(1)
  expect(history.undo()).toBe(true)

  expect(store.getState()).toBe(initial)
  expect(history.getHistory()).toEqual([])
  expect(history.undo()).toBe(false)
})

it('history: same state reference update -> no undo entry is added', () => {
  const history = createHistory<Counter>()
  const store = createStore(history.middleware(counter))

  store.setState(store.getState())

  expect(history.getHistory()).toEqual([])
})

it('history: replacement adds a field -> undo removes that field', () => {
  const history = createHistory<{ count: number; extra?: string }>()
  const store = createStore(history.middleware(() => ({ count: 0 })))
  store.setState({ count: 1, extra: 'temporary' }, true)

  history.undo()

  expect(store.getState()).toEqual({ count: 0 })
})

it('history outside logger: undo bypasses the inner logger -> only the action is logged', () => {
  const history = createHistory<Counter>()
  const entries: LogEntry<Counter>[] = []
  const store = createStore(history.middleware(logger(counter, (entry) => entries.push(entry))))
  store.getState().increment()

  history.undo()

  expect(entries.map(({ phase }) => phase)).toEqual(['before', 'after'])
})

it('logger outside history: undo passes through the outer logger -> restore is also logged', () => {
  const history = createHistory<Counter>()
  const entries: LogEntry<Counter>[] = []
  const store = createStore(logger(history.middleware(counter), (entry) => entries.push(entry)))
  store.getState().increment()

  history.undo()

  expect(entries.map(({ state }) => state.count)).toEqual([0, 1, 1, 0])
})
