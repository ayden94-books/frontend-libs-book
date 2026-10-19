export function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}

export function createFakeFetcher<T>() {
  const requests: Array<ReturnType<typeof deferred<T>> & {
    key: string
    signal?: AbortSignal
  }> = []
  const fetcher = (key: string, signal?: AbortSignal): Promise<T> => {
    const request = { ...deferred<T>(), key, signal }
    requests.push(request)
    const onAbort = () => request.reject(signal?.reason)
    signal?.addEventListener('abort', onAbort, { once: true })
    if (signal?.aborted) {
      onAbort()
    }
    return request.promise.finally(() => {
      signal?.removeEventListener('abort', onAbort)
    })
  }
  return { fetcher, requests }
}
