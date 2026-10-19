import { Subscribable } from './subscribable'
import type { Mutation, MutationCallbacks, MutationOptions, MutationState } from './mutation'
import type { QueryClient } from './queryClient'

export class MutationObserver<T, V, C = unknown> extends Subscribable<(state: MutationState<T, V, C>) => void> {
  private current?: Mutation<T, V, C>
  private unsubscribe?: () => void
  constructor(private client: QueryClient, public options: MutationOptions<T, V, C>) { super() }
  getCurrentResult() { return this.current?.state }
  mutate(variables: V, callbacks: MutationCallbacks<T, V, C> = {}) {
    this.unsubscribe?.()
    const mutation = this.client.mutationCache.build(this.client, this.options)
    this.current = mutation
    this.unsubscribe = mutation.subscribe((state) => {
      if (this.hasListeners()) {
        if (state.status === 'success') {
          callbacks.onSuccess?.(state.data as T, variables, state.context, mutation.functionContext)
          callbacks.onSettled?.(state.data, null, variables, state.context, mutation.functionContext)
        } else if (state.status === 'error') {
          callbacks.onError?.(state.error, variables, state.context, mutation.functionContext)
          callbacks.onSettled?.(undefined, state.error, variables, state.context, mutation.functionContext)
        }
        this.listeners.forEach((listener) => listener(state))
      }
    })
    return mutation.execute(variables)
  }
  reset() {
    this.unsubscribe?.()
    this.current = undefined
  }
}
