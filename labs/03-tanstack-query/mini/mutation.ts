import { Subscribable } from './subscribable'
import type { QueryClient } from './queryClient'
import type { MutationCache } from './mutationCache'
import type { QueryKey } from './utils'

export type MutationContext = { client: QueryClient; mutationKey?: QueryKey; meta?: unknown }
export type MutationState<T, V, C> = {
  status: 'idle' | 'pending' | 'success' | 'error'
  data: T | undefined
  error: unknown
  variables: V | undefined
  context: C | undefined
}
export type MutationCallbacks<T, V, C> = {
  onSuccess?: (data: T, variables: V, result: C | undefined, context: MutationContext) => unknown
  onError?: (error: unknown, variables: V, result: C | undefined, context: MutationContext) => unknown
  onSettled?: (data: T | undefined, error: unknown, variables: V, result: C | undefined, context: MutationContext) => unknown
}
export type MutationOptions<T, V, C> = MutationCallbacks<T, V, C> & {
  mutationKey?: QueryKey
  meta?: unknown
  mutationFn: (variables: V, context: MutationContext) => T | Promise<T>
  onMutate?: (variables: V, context: MutationContext) => C | Promise<C>
}
export class Mutation<T, V, C> extends Subscribable<(state: MutationState<T, V, C>) => void> {
  state: MutationState<T, V, C> = {
    status: 'idle', data: undefined, error: null, variables: undefined, context: undefined,
  }
  readonly functionContext: MutationContext
  constructor(
    client: QueryClient,
    public mutationId: number,
    private cache: MutationCache,
    public options: MutationOptions<T, V, C>,
  ) {
    super()
    this.functionContext = { client, mutationKey: options.mutationKey, meta: options.meta }
  }
  async execute(variables: V): Promise<T> {
    const context = this.functionContext
    this.update({ status: 'pending', variables, data: undefined, error: null, context: undefined })
    try {
      await this.cache.config.onMutate?.(variables, this, context)
      this.update({ context: await this.options.onMutate?.(variables, context) })
      const data = await this.options.mutationFn(variables, context)
      await this.cache.config.onSuccess?.(data, variables, this.state.context, this, context)
      await this.options.onSuccess?.(data, variables, this.state.context, context)
      await this.cache.config.onSettled?.(data, null, variables, this.state.context, this, context)
      await this.options.onSettled?.(data, null, variables, this.state.context, context)
      this.update({ status: 'success', data })
      return data
    } catch (error) {
      await this.cache.config.onError?.(error, variables, this.state.context, this, context)
      await this.options.onError?.(error, variables, this.state.context, context)
      await this.cache.config.onSettled?.(undefined, error, variables, this.state.context, this, context)
      await this.options.onSettled?.(undefined, error, variables, this.state.context, context)
      this.update({ status: 'error', error, data: undefined })
      throw error
    }
  }
  private update(patch: Partial<MutationState<T, V, C>>) {
    this.state = { ...this.state, ...patch }
    this.listeners.forEach((listener) => listener(this.state))
    this.cache.notify(this)
  }
}
