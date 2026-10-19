import { Mutation } from './mutation'
import { Subscribable } from './subscribable'
import type { MutationContext, MutationOptions } from './mutation'
import type { QueryClient } from './queryClient'

export type MutationRecord = { mutationId: number; state: { status: string } }
export type MutationCacheConfig = {
  onMutate?: (variables: unknown, mutation: MutationRecord, context: MutationContext) => unknown
  onSuccess?: (data: unknown, variables: unknown, result: unknown, mutation: MutationRecord, context: MutationContext) => unknown
  onError?: (error: unknown, variables: unknown, result: unknown, mutation: MutationRecord, context: MutationContext) => unknown
  onSettled?: (data: unknown, error: unknown, variables: unknown, result: unknown, mutation: MutationRecord, context: MutationContext) => unknown
}
export class MutationCache extends Subscribable<(mutation: MutationRecord) => void> {
  private mutations = new Set<MutationRecord>()
  private id = 0
  constructor(public config: MutationCacheConfig = {}) { super() }
  build<T, V, C>(client: QueryClient, options: MutationOptions<T, V, C>) {
    const mutation = new Mutation(client, ++this.id, this, options)
    this.mutations.add(mutation)
    return mutation
  }
  getAll() { return [...this.mutations] }
  notify(mutation: MutationRecord) { this.listeners.forEach((listener) => listener(mutation)) }
  clear() { this.mutations.clear() }
}
