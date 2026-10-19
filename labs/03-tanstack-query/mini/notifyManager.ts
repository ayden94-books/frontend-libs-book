export function createNotifyManager() {
  let depth = 0
  let queue: Array<() => void> = []
  let scheduler = (callback: () => void) => { setTimeout(callback, 0) }
  let notify = (callback: () => void) => callback()
  let batchNotify = (callback: () => void) => callback()

  const schedule = (callback: () => void) => {
    if (depth > 0) {
      queue.push(callback)
    } else {
      scheduler(() => notify(callback))
    }
  }
  return {
    batch<T>(callback: () => T): T {
      depth++
      try {
        return callback()
      } finally {
        depth--
        if (depth === 0 && queue.length > 0) {
          const pending = queue
          queue = []
          scheduler(() => batchNotify(() => pending.forEach(notify)))
        }
      }
    },
    batchCalls<T extends unknown[]>(callback: (...args: T) => void) {
      return (...args: T) => schedule(() => callback(...args))
    },
    schedule,
    setScheduler(next: (callback: () => void) => void) { scheduler = next },
    setNotifyFunction(next: (callback: () => void) => void) { notify = next },
    setBatchNotifyFunction(next: (callback: () => void) => void) { batchNotify = next },
  }
}
export const notifyManager = createNotifyManager()
