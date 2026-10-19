import { expect, it } from 'vitest'
import * as z from 'zod'
import { zodResolver } from '@hookform/resolvers/zod'
import { miniZodResolver } from './resolver'
import { createMiniControl } from './createMiniControl'

const resolverOptions = { fields: {}, shouldUseNativeValidation: false }

it('resolver: nested first issue -> official error type and message agree', async () => {
  const schema = z.object({ user: z.object({ email: z.string().email('invalid email') }) })
  const values = { user: { email: 'bad' } }

  const mini = await miniZodResolver(schema)(values)
  const real = await zodResolver(schema)(values, undefined, resolverOptions)

  expect(mini.values).toEqual(real.values)
  expect(real.errors).toMatchObject(mini.errors)
})

it('resolver: async refinement and transform -> submitted values are parsed output', async () => {
  let release!: (valid: boolean) => void
  const allowed = new Promise<boolean>((resolve) => { release = resolve })
  const schema = z.object({ name: z.string().transform((value) => value.trim()).refine(() => allowed, 'taken') })
  const values = { name: ' Ada ' }
  const miniResult = miniZodResolver(schema)(values)
  const realResult = zodResolver(schema)(values, undefined, resolverOptions)

  release(true)

  expect(await miniResult).toEqual(await realResult)
  const control = createMiniControl({ defaultValues: values, resolver: miniZodResolver(schema) })
  let submitted: unknown
  await control.handleSubmit((output) => { submitted = output })()
  expect(submitted).toEqual({ name: 'Ada' })
  expect(control.getValues()).toEqual(values)
})

it('official resolver: criteria all and raw -> options intentionally absent in mini', async () => {
  const schema = z.object({ name: z.string().min(3, 'short').regex(/^\d+$/, 'digits').transform((value) => value.trim()) })

  const result = await zodResolver(schema)({ name: 'a' }, undefined, { ...resolverOptions, criteriaMode: 'all' })
  const raw = await zodResolver(z.object({ name: z.string().trim() }), undefined, { raw: true })(
    { name: ' Ada ' }, undefined, resolverOptions,
  )

  expect(result.errors.name?.types).toEqual({ too_small: 'short', invalid_format: 'digits' })
  expect(raw.values).toEqual({ name: ' Ada ' })
})

it('official resolver: array-level issue -> root beside element errors', async () => {
  const schema = z.object({ users: z.array(z.object({ name: z.string().min(1, 'name') })).min(2, 'two users') })

  const result = await zodResolver(schema)({ users: [{ name: '' }] }, undefined, {
    ...resolverOptions, names: ['users.0.name'],
  })

  expect(result.errors.users).toMatchObject({ 0: { name: { message: 'name' } }, root: { message: 'two users' } })
})

it('field trigger: parent resolver error disappears -> previous ancestor error removed', async () => {
  const control = createMiniControl({
    defaultValues: { user: { name: '' } },
    resolver: async (values) => ({
      values,
      errors: (values.user as { name: string }).name ? {} : { user: { type: 'custom', message: 'profile' } },
    }),
  })
  await control.trigger('user.name')
  expect(control.getState().errors).toEqual({ user: { type: 'custom', message: 'profile' } })

  control.setValue('user.name', 'Ada')
  await control.trigger('user.name')

  expect(control.getState().errors).toEqual({})
})
