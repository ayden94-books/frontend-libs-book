import { createFormControl } from 'react-hook-form'
import { expect, it, vi } from 'vitest'

it('중첩 현재값을 바꾸어도 전달한 기본값 객체는 바뀌지 않습니다', () => {
  const defaults = { user: { name: 'Ada' } }
  const form = createFormControl({ defaultValues: defaults })
  const stop = form.subscribe({ formState: { values: true }, callback: vi.fn() })

  form.setValue('user.name', 'Grace')

  expect(defaults.user.name).toBe('Ada')
  expect(form.getValues('user.name')).toBe('Grace')
  stop()
})

it('기본값으로 돌아오면 dirty는 사라지고 touched는 남습니다', () => {
  const form = createFormControl({ defaultValues: { name: 'Ada' } })
  const states: (boolean | undefined)[] = []
  const stop = form.subscribe({
    formState: { isDirty: true, dirtyFields: true, touchedFields: true },
    callback: ({ isDirty }) => states.push(isDirty),
  })
  form.register('name')
  form.setValue('name', 'Grace', { shouldDirty: true, shouldTouch: true })

  form.setValue('name', 'Ada', { shouldDirty: true })

  expect(states.at(-1)).toBe(false)
  expect(form.getFieldState('name')).toMatchObject({ isDirty: false, isTouched: true })
  stop()
})

it('reset에 준 값은 다음 reset의 기준이 됩니다', () => {
  const form = createFormControl({ defaultValues: { name: 'Ada' } })
  form.reset({ name: 'Grace' })
  form.setValue('name', 'Lin')

  form.reset()

  expect(form.getValues('name')).toBe('Grace')
})

it('resetField의 새 기본값은 그 필드의 되돌리기 기준이 됩니다', () => {
  const form = createFormControl({ defaultValues: { name: 'Ada' } })
  const stop = form.subscribe({ formState: { values: true }, callback: vi.fn() })
  form.register('name')
  form.resetField('name', { defaultValue: 'Grace' })
  form.setValue('name', 'Lin')

  form.resetField('name')

  expect(form.getValues('name')).toBe('Grace')
  stop()
})

it('keepDirtyValues는 수정한 값만 남기고 나머지는 새 값으로 바꿉니다', () => {
  const form = createFormControl({ defaultValues: { name: 'Ada', city: 'Seoul' } })
  const stop = form.subscribe({ formState: { dirtyFields: true }, callback: vi.fn() })
  form.register('name')
  form.register('city')
  form.setValue('name', 'Grace', { shouldDirty: true })

  form.reset({ name: 'Server', city: 'Busan' }, { keepDirtyValues: true })

  expect(form.getValues()).toEqual({ name: 'Grace', city: 'Busan' })
  stop()
})

it('희소 배열의 길이와 빈 슬롯은 기본값과 reset에서 보존됩니다', () => {
  const form = createFormControl<{ items: string[] }>({ defaultValues: { items: new Array<string>(3) } })
  expect(form.getValues('items')).toHaveLength(3)

  form.reset({ items: new Array<string>(5) })

  expect(form.getValues('items')).toHaveLength(5)
  expect(Object.keys(form.getValues('items'))).toEqual([])
})

it('같은 시간을 가진 새 Date는 dirty가 아닙니다', () => {
  const form = createFormControl({ defaultValues: { date: new Date(1000) } })
  const stop = form.subscribe({ formState: { isDirty: true, dirtyFields: true }, callback: vi.fn() })
  form.register('date')

  form.setValue('date', new Date(1000), { shouldDirty: true })

  expect(form.getFieldState('date').isDirty).toBe(false)
  stop()
})
