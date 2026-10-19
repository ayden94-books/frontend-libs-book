import { expect, it, vi } from 'vitest'
import { Subscribable } from '../mini/subscribable'

class Counter extends Subscribable<(value: number) => void> {
  starts = 0
  stops = 0
  protected override onSubscribe() { this.starts++ }
  protected override onUnsubscribe() { this.stops++ }
  emit(value: number) { this.listeners.forEach((listener) => listener(value)) }
}

it('Subscribable: shared callback registered twice -> one listener and two hooks', () => {
  const source = new Counter()
  const listener = vi.fn()
  const { subscribe } = source

  const unsubscribe = subscribe(listener)
  subscribe(listener)
  source.emit(7)
  unsubscribe()

  expect(listener).toHaveBeenCalledExactlyOnceWith(7)
  expect(source.starts).toBe(2)
  expect(source.stops).toBe(1)
  expect(source.hasListeners()).toBe(false)
})
