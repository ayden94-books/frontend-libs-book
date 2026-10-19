import { environmentManager } from './environmentManager'
import { focusManager } from './focusManager'
import { onlineManager } from './onlineManager'
import { timeoutManager } from './timeoutManager'

export class CancelledError extends Error {
  constructor(public revert = true) { super('CancelledError') }
}
export const defaultRetryDelay = (failureCount: number) =>
  Math.min(1000 * 2 ** failureCount, 30_000)

export type RetryOptions = {
  retry?: number | boolean
  retryDelay?: number | ((failureCount: number) => number)
}
export function createRetryer<T>(config: RetryOptions & {
  fn: () => T | Promise<T>
  onFail?: (count: number, error: unknown) => void
  onPause?: () => void
  onContinue?: () => void
  onCancel?: () => void
}) {
  let settled = false
  let started = false
  let failures = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  let resume: (() => void) | undefined
  let resolve!: (data: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  const fail = (error: unknown) => {
    if (!settled) { settled = true; reject(error) }
  }
  const run = () => {
    if (settled) { return }
    let value: T | Promise<T>
    try { value = config.fn() } catch (error) { value = Promise.reject(error) }
    Promise.resolve(value).then((data) => {
      if (!settled) { settled = true; resolve(data) }
    }, (error: unknown) => {
      if (settled) { return }
      const retry = config.retry ?? (environmentManager.isServer() ? 0 : 3)
      if (retry !== true && (retry === false || failures >= retry)) {
        fail(error)
        return
      }
      const delay = typeof config.retryDelay === 'number'
        ? config.retryDelay
        : (config.retryDelay ?? defaultRetryDelay)(failures)
      failures++
      config.onFail?.(failures, error)
      timer = timeoutManager.setTimeout(() => gate(true), delay)
    })
  }
  const gate = (isRetry: boolean) => {
    if (settled) { return }
    if (onlineManager.isOnline() && (!isRetry || focusManager.isFocused())) {
      run()
    } else {
      config.onPause?.()
      resume = () => {
        if (onlineManager.isOnline() && (!isRetry || focusManager.isFocused())) {
          resume = undefined
          config.onContinue?.()
          run()
        }
      }
    }
  }
  return {
    promise,
    start() {
      if (!started) { started = true; gate(false) }
      return promise
    },
    continue() { resume?.() },
    cancel() {
      if (!settled) {
        timeoutManager.clearTimeout(timer)
        resume = undefined
        fail(new CancelledError())
        config.onCancel?.()
      }
    },
  }
}
