import { useEffect, useMemo } from 'react'
import type { ReactNode } from 'react'
import { useQueryClient } from './QueryClientProvider'
import { hydrate } from './hydration'
import type { DehydratedState } from './hydration'

export function HydrationBoundary({ state, children }: {
  state: DehydratedState
  children: ReactNode
}) {
  const client = useQueryClient()
  const existing = useMemo(() => {
    const incoming = state.queries.filter((entry) => !client.queryCache.get(entry.queryHash))
    const queued = state.queries.filter((entry) => client.queryCache.get(entry.queryHash))
    hydrate(client, { queries: incoming })
    return { queries: queued }
  }, [client, state])
  useEffect(() => { hydrate(client, existing) }, [client, existing])
  return children
}
