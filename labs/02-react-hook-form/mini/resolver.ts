import type * as z from 'zod'
import { get, set } from './paths'

export type ResolverResult = { values: Record<string, unknown>; errors: Record<string, unknown> }
export type MiniResolver = (values: Record<string, unknown>) => Promise<ResolverResult>

export function miniZodResolver(schema: z.ZodType<Record<string, unknown>>): MiniResolver {
  return async (values) => {
    const result = await schema.safeParseAsync(values)
    if (result.success) { return { values: result.data, errors: {} } }
    const errors: Record<string, unknown> = {}
    for (const issue of result.error.issues) {
      const path = issue.path.join('.') || 'root'
      if (!get(errors, path)) {
        set(errors, path, { type: issue.code, message: issue.message })
      }
    }
    return { values: {}, errors }
  }
}
