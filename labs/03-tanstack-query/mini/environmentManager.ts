const defaultIsServer = () => typeof window === 'undefined' || 'Deno' in globalThis
let isServer = defaultIsServer

export const environmentManager = {
  isServer: () => isServer(),
  setIsServer: (check: () => boolean) => { isServer = check },
  reset: () => { isServer = defaultIsServer },
}
