import { createContext, useContext, useEffect } from 'react'
import type { ReactNode } from 'react'
import type { QueryClient } from './queryClient'

const QueryClientContext = createContext<QueryClient | undefined>(undefined)
export function QueryClientProvider({ client, children }: { client: QueryClient; children: ReactNode }) {
  useEffect(() => {
    client.mount()
    return () => client.unmount()
  }, [client])
  return <QueryClientContext.Provider value={client}>{children}</QueryClientContext.Provider>
}
export function useQueryClient() {
  const client = useContext(QueryClientContext)
  if (!client) { throw new Error('No QueryClientProvider') }
  return client
}
