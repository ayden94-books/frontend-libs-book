import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createNotifyManager } from '../mini/notifyManager'
import { focusManager } from '../mini/focusManager'
import { onlineManager } from '../mini/onlineManager'
import { environmentManager } from '../mini/environmentManager'
import { timeoutManager } from '../mini/timeoutManager'
import { QueryClient } from '../mini/queryClient'
import { QueryObserver } from '../mini/queryObserver'
import { deferred } from '../01-server-state/fakeFetcher'

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  focusManager.setFocused(undefined); onlineManager.setOnline(true)
  environmentManager.reset(); timeoutManager.reset()
  vi.clearAllTimers(); vi.useRealTimers()
})

it('notifyManager: nested transaction throws -> queued callbacks still flush once', async () => {
  const manager = createNotifyManager()
  const order: number[] = []
  const batch = vi.fn((callback: () => void) => callback())
  manager.setBatchNotifyFunction(batch)

  expect(() => manager.batch(() => {
    manager.schedule(() => order.push(1))
    manager.batch(() => manager.schedule(() => order.push(2)))
    throw new Error('stop')
  })).toThrow('stop')
  expect(order).toEqual([])
  await vi.advanceTimersByTimeAsync(0)

  expect(order).toEqual([1, 2])
  expect(batch).toHaveBeenCalledTimes(1)
})

it('focusManager: stale active query receives focus -> one shared refetch', async () => {
  const client = new QueryClient()
  const gate = deferred<string>()
  const fn = vi.fn(() => gate.promise)
  const observer = new QueryObserver(client, {
    queryKey: ['x'], initialData: 'old', refetchOnMount: false, queryFn: fn,
  })
  const stop = observer.subscribe(() => {})
  client.mount()
  focusManager.setFocused(false)

  focusManager.setFocused(true)
  const pending = observer.query.promise
  gate.resolve('new')
  await pending

  expect(fn).toHaveBeenCalledTimes(1)
  expect(observer.getCurrentResult().data).toBe('new')
  stop(); client.unmount(); client.clear()
})

it('onlineManager: paused request and mounted client -> reconnect resumes', async () => {
  onlineManager.setOnline(false)
  const client = new QueryClient()
  client.mount()
  const fn = vi.fn(() => 'online')
  const pending = client.fetchQuery({ queryKey: ['x'], queryFn: fn })
  expect(client.queryCache.getAll()[0].state.fetchStatus).toBe('paused')

  onlineManager.setOnline(true)

  await expect(pending).resolves.toBe('online')
  expect(fn).toHaveBeenCalledTimes(1)
  client.unmount(); client.clear()
})

it('environmentManager: server override -> GC defaults to Infinity', () => {
  environmentManager.setIsServer(() => true)
  const client = new QueryClient()

  const query = client.queryCache.build({ queryKey: ['x'] })

  expect(query.gcTime).toBe(Infinity)
  client.clear()
})

it('timeoutManager: custom provider -> schedule and cancel go through provider', () => {
  const schedule = vi.fn((callback: () => void, delay: number) => setTimeout(callback, delay))
  const cancel = vi.fn((id: ReturnType<typeof setTimeout> | undefined) => clearTimeout(id))
  timeoutManager.setTimeoutProvider({ setTimeout: schedule, clearTimeout: cancel })

  const id = timeoutManager.setTimeout(() => {}, 20)
  timeoutManager.clearTimeout(id)

  expect(schedule).toHaveBeenCalledTimes(1)
  expect(cancel).toHaveBeenCalledWith(id)
})
