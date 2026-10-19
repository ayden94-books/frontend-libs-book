import { createContext, useContext, useState } from 'react'
import type { ReactNode } from 'react'

export function createResetBoundary() {
  let reset = false
  return {
    reset: () => { reset = true },
    clearReset: () => { reset = false },
    isReset: () => reset,
  }
}
type ResetBoundary = ReturnType<typeof createResetBoundary>
const ResetContext = createContext(createResetBoundary())
export const useQueryErrorResetBoundary = () => useContext(ResetContext)
export function QueryErrorResetBoundary({ children }: {
  children: (boundary: ResetBoundary) => ReactNode
}) {
  const [boundary] = useState(createResetBoundary)
  return <ResetContext.Provider value={boundary}>{children(boundary)}</ResetContext.Provider>
}
