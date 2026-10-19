type Timer = ReturnType<typeof setTimeout>
export type TimeoutProvider = {
  setTimeout: (callback: () => void, delay: number) => Timer
  clearTimeout: (timer: Timer | undefined) => void
}
const defaultProvider: TimeoutProvider = {
  setTimeout: (callback, delay) => setTimeout(callback, delay),
  clearTimeout: (timer) => clearTimeout(timer),
}
let provider = defaultProvider
export const timeoutManager = {
  setTimeout: (callback: () => void, delay: number) => provider.setTimeout(callback, delay),
  clearTimeout: (timer: Timer | undefined) => provider.clearTimeout(timer),
  setTimeoutProvider: (next: TimeoutProvider) => { provider = next },
  reset: () => { provider = defaultProvider },
}
