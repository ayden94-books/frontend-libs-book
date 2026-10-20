import { createFormControl } from 'react-hook-form'
import type { FieldErrors, ResolverResult } from 'react-hook-form'
import { expect, it, vi } from 'vitest'

it('배열값을 하나의 필드로 등록하면 dirty는 boolean입니다', () => {
  const form = createFormControl({ defaultValues: { fruits: ['apple'] } })
  const listener = vi.fn()
  const stop = form.subscribe({ formState: { dirtyFields: true }, callback: listener })
  form.register('fruits')

  form.setValue('fruits', ['apple', 'pear'], { shouldDirty: true })

  expect(listener.mock.calls.at(-1)?.[0].dirtyFields).toEqual({ fruits: true })
  stop()
})

it('각 행의 이름을 등록하면 바뀐 행의 경로만 dirty에 남습니다', () => {
  const form = createFormControl({ defaultValues: { users: [{ name: 'Ada' }, { name: 'Grace' }] } })
  const listener = vi.fn()
  const stop = form.subscribe({ formState: { dirtyFields: true }, callback: listener })
  form.register('users.0.name')
  form.register('users.1.name')

  form.setValue('users.1.name', 'Lin', { shouldDirty: true })

  expect(listener.mock.calls.at(-1)?.[0].dirtyFields).toEqual({ users: [undefined, { name: true }] })
  stop()
})

it('형제 필드의 dirty와 touched는 서로 지우지 않습니다', () => {
  const form = createFormControl({ defaultValues: { user: { name: 'Ada', city: 'Seoul' } } })
  const stop = form.subscribe({ formState: { dirtyFields: true, touchedFields: true }, callback: vi.fn() })
  form.register('user.name')
  form.register('user.city')
  form.setValue('user.name', 'Grace', { shouldDirty: true, shouldTouch: true })
  form.setValue('user.city', 'Busan', { shouldDirty: true })

  form.setValue('user.name', 'Ada', { shouldDirty: true })

  expect(form.getFieldState('user.name')).toMatchObject({ isDirty: false, isTouched: true })
  expect(form.getFieldState('user.city')).toMatchObject({ isDirty: true, isTouched: false })
  stop()
})

it('행 전체를 등록한 필드는 부모 배열 오류의 해제까지 연결합니다', async () => {
  type Values = { users: { name: string }[] }
  const form = createFormControl<Values>({
    defaultValues: { users: [{ name: '' }] },
    mode: 'onChange',
    resolver: (values) => {
      const errors: FieldErrors<Values> = values.users[0].name ? {} : {
        users: { type: 'group', message: 'a name is required' },
      }
      return Object.keys(errors).length ? { values: {}, errors } : { values, errors: {} }
    },
  })
  const field = form.register('users.0')
  await form.trigger()
  expect(form.getErrors('users')).toMatchObject({ type: 'group' })

  await field.onChange({ target: { name: 'users.0', value: { name: 'Ada' } }, type: 'change' })

  expect(form.getErrors()).toEqual({})
})

it('더 깊은 자식은 객체 등록 경계를 넘어 부모 오류를 자동으로 지우지 않습니다', async () => {
  type Values = { users: { name: string }[] }
  const form = createFormControl<Values>({
    defaultValues: { users: [{ name: '' }] },
    mode: 'onChange',
    resolver: (values): ResolverResult<Values> => values.users[0].name
      ? { values, errors: {} }
      : { values: {}, errors: { users: { type: 'group', message: 'a name is required' } } },
  })
  const field = form.register('users.0.name')
  await form.trigger()

  await field.onChange({ target: { name: 'users.0.name', value: 'Ada' }, type: 'change' })

  expect(form.getErrors('users')).toMatchObject({ type: 'group' })
  expect(await form.trigger()).toBe(true)
  expect(form.getErrors()).toEqual({})
})
