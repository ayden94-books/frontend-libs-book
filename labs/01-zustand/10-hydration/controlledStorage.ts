import type { StateStorage } from 'zustand/middleware'

export function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve
    reject = onReject
  })
  return { promise, resolve, reject }
}

export function createControlledStorage() {
  const reads: Array<ReturnType<typeof deferred<string | null>>> = []
  const writes: Array<[string, string]> = []
  const removals: string[] = []
  const storage: StateStorage = {
    getItem: () => {
      const read = deferred<string | null>()
      reads.push(read)
      return read.promise
    },
    setItem: (name, value) => { writes.push([name, value]) },
    removeItem: (name) => { removals.push(name) },
  }
  return { storage, reads, writes, removals }
}
