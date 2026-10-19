import { createContext, useContext } from 'react'
const IsRestoringContext = createContext(false)
export const IsRestoringProvider = IsRestoringContext.Provider
export const useIsRestoring = () => useContext(IsRestoringContext)
