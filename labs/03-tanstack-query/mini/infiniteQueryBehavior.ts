export type InfiniteData<T, P> = { pages: T[]; pageParams: P[] }
export type PageOptions<T, P> = {
  initialPageParam: P
  queryFn: (context: { pageParam: P; signal: AbortSignal }) => T | Promise<T>
  getNextPageParam: (last: T, pages: T[], lastParam: P, params: P[]) => P | undefined | null
}
export function getNextPageParam<T, P>(options: PageOptions<T, P>, data: InfiniteData<T, P>) {
  const last = data.pages.length - 1
  return last < 0 ? undefined :
    options.getNextPageParam(data.pages[last], data.pages, data.pageParams[last], data.pageParams)
}
export function infiniteQueryBehavior<T, P>(
  options: PageOptions<T, P>,
  previous: InfiniteData<T, P> | undefined,
  direction: 'next' | 'refetch',
) {
  return async ({ signal }: { signal: AbortSignal }): Promise<InfiniteData<T, P>> => {
    const result: InfiniteData<T, P> = direction === 'next' && previous
      ? { pages: [...previous.pages], pageParams: [...previous.pageParams] }
      : { pages: [], pageParams: [] }
    const count = direction === 'next' ? 1 : Math.max(previous?.pages.length ?? 0, 1)
    for (let index = 0; index < count; index++) {
      signal.throwIfAborted()
      const param = result.pages.length === 0
        ? previous?.pageParams[0] ?? options.initialPageParam
        : getNextPageParam(options, result)
      if (param === null || param === undefined) { break }
      const page = await options.queryFn({ pageParam: param, signal })
      result.pages.push(page)
      result.pageParams.push(param)
    }
    return result
  }
}
