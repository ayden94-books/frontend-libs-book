import type { StateCreator, StoreMutatorIdentifier } from 'zustand/vanilla'

export type Logger = <
  T,
  Mis extends [StoreMutatorIdentifier, unknown][] = [],
  Mos extends [StoreMutatorIdentifier, unknown][] = [],
>(
  initialize: StateCreator<T, Mis, Mos>,
  write: (state: T) => void,
) => StateCreator<T, Mis, Mos>

function loggerImpl<T>(
  initialize: StateCreator<T, [], []>,
  write: (state: T) => void,
): StateCreator<T, [], []> {
  return (set, get, api) => {
    const loggedSet: typeof set = (...args) => {
      const result = set(...(args as Parameters<typeof set>))
      write(get())
      return result
    }
    const originalSetState = api.setState
    api.setState = (...args) => {
      const result = originalSetState(...(args as Parameters<typeof originalSetState>))
      write(api.getState())
      return result
    }
    return initialize(loggedSet, get, api)
  }
}

export const typedLogger = loggerImpl as Logger
