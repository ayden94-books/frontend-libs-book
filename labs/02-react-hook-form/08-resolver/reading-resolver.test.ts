import { createFormControl } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import * as z from 'zod'
import { expect, expectTypeOf, it, vi } from 'vitest'

const options = { fields: {}, shouldUseNativeValidation: false }

it('제출에는 변환된 값을 전달하지만 입력 저장소에는 원문을 남깁니다', async () => {
  const schema = z.object({ amount: z.string().transform(Number), name: z.string().trim() })
  const form = createFormControl<z.input<typeof schema>, unknown, z.output<typeof schema>>({
    defaultValues: { amount: '42', name: ' Ada ' },
    resolver: zodResolver(schema),
  })
  const submitted = vi.fn<(values: z.output<typeof schema>) => void>()

  await form.handleSubmit(submitted)()

  expect(submitted.mock.calls[0][0]).toEqual({ amount: 42, name: 'Ada' })
  expect(form.getValues()).toEqual({ amount: '42', name: ' Ada ' })
  expectTypeOf(form.getValues('amount')).toEqualTypeOf<string>()
  expectTypeOf<z.output<typeof schema>['amount']>().toEqualTypeOf<number>()
})

it('raw는 검증을 실행하되 성공 결과로 원래 입력을 돌려줍니다', async () => {
  const schema = z.object({ name: z.string().trim().min(2, 'short') })
  const resolver = zodResolver(schema, undefined, { raw: true })

  const valid = await resolver({ name: ' Ada ' }, undefined, options)
  const invalid = await resolver({ name: ' ' }, undefined, options)

  expect(valid.values).toEqual({ name: ' Ada ' })
  expect(invalid.values).toEqual({})
  expect(invalid.errors.name?.message).toBe('short')
})

it('중첩 Zod issue는 폼의 중첩 오류 트리로 바뀝니다', async () => {
  const schema = z.object({ user: z.object({ email: z.string().email('email') }) })

  const result = await zodResolver(schema)({ user: { email: 'invalid' } }, undefined, options)

  expect(result.values).toEqual({})
  expect(result.errors.user?.email).toMatchObject({ type: 'invalid_format', message: 'email' })
})

it('criteriaMode all은 같은 필드의 서로 다른 오류 코드를 모읍니다', async () => {
  const schema = z.object({ name: z.string().min(3, 'short').regex(/^\d+$/, 'digits') })

  const result = await zodResolver(schema)({ name: 'a' }, undefined, { ...options, criteriaMode: 'all' })

  expect(result.errors.name?.types).toEqual({ too_small: 'short', invalid_format: 'digits' })
})

it('배열 전체 오류는 root에 두고 개별 행 오류도 유지합니다', async () => {
  const schema = z.object({ users: z.array(z.object({ name: z.string().min(1, 'name') })).min(2, 'two users') })

  const result = await zodResolver(schema)({ users: [{ name: '' }] }, undefined, {
    ...options, names: ['users.0.name'],
  })

  expect(result.errors.users?.root?.message).toBe('two users')
  expect(result.errors.users?.[0]?.name?.message).toBe('name')
})

it('비동기 refinement의 직접 완료 신호를 기다립니다', async () => {
  let release!: (valid: boolean) => void
  const allowed = new Promise<boolean>((resolve) => { release = resolve })
  const schema = z.object({ name: z.string().refine(() => allowed, 'taken') })
  const pending = zodResolver(schema)({ name: 'Ada' }, undefined, options)

  release(false)

  expect((await pending).errors.name?.message).toBe('taken')
})

it('일반 실행 예외는 필드 오류로 숨기지 않고 다시 던집니다', async () => {
  const failure = new Error('parser failure')
  const schema = z.object({ name: z.string().transform(() => { throw failure }) })

  const result = zodResolver(schema)({ name: 'Ada' }, undefined, options)

  await expect(result).rejects.toBe(failure)
})
