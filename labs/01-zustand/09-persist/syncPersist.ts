import type { StateCreator } from 'zustand/vanilla'

type SyncStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

export type SyncPersistOptions<T, P> = {
  name: string
  storage: SyncStorage
  partialize: (state: T) => P
  decode: (value: unknown) => P
  version?: number
  migrate?: (value: unknown, oldVersion: number) => P
  merge?: (saved: P, current: T) => T
}

export function syncPersist<T extends object, P extends object>(
  initialize: StateCreator<T, [], []>,
  options: SyncPersistOptions<T, P>,
): StateCreator<T, [], []> {
  return (set, get, api) => {
    const version = options.version ?? 0
    const write = (state: T) => options.storage.setItem(options.name, JSON.stringify({
      state: options.partialize(state), version,
    }))
    const savedSet = api.setState
    api.setState = (...args) => {
      savedSet(...(args as Parameters<typeof savedSet>))
      write(get())
    }
    const savedInitial = initialize((...args) => {
      set(...(args as Parameters<typeof set>))
      write(get())
    }, get, api)
    api.getInitialState = () => savedInitial
    const text = options.storage.getItem(options.name)
    if (text === null) {
      return savedInitial
    }
    const envelope: unknown = JSON.parse(text)
    if (typeof envelope !== 'object' || envelope === null || !('state' in envelope)) {
      throw new Error('Invalid persisted envelope')
    }
    const oldVersion = 'version' in envelope && typeof envelope.version === 'number'
      ? envelope.version
      : version
    const migrated = oldVersion !== version
    if (migrated && !options.migrate) {
      return savedInitial
    }
    const saved = migrated && options.migrate
      ? options.migrate(envelope.state, oldVersion)
      : options.decode(envelope.state)
    const restored = options.merge
      ? options.merge(saved, savedInitial)
      : Object.assign({}, savedInitial, saved)
    if (migrated) {
      write(restored)
    }
    return restored
  }
}

export function decodeCount(value: unknown): { count: number } {
  if (typeof value !== 'object' || value === null || !('count' in value)
    || typeof value.count !== 'number') {
    throw new Error('Persisted count must be a number')
  }
  return { count: value.count }
}
