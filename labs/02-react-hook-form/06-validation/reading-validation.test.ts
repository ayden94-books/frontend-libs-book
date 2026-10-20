import { createFormControl } from 'react-hook-form'
import { expect, it, vi } from 'vitest'

it.each(['firstError', 'all'] as const)('criteriaMode %s는 첫 오류와 전체 오류 수집을 구분합니다', async (criteriaMode) => {
  const form = createFormControl({ defaultValues: { name: 'ab' }, criteriaMode })
  form.register('name', {
    minLength: { value: 3, message: 'short' },
    pattern: { value: /^\d+$/, message: 'digits' },
  })

  expect(await form.trigger('name')).toBe(false)

  const error = form.getFieldState('name').error
  expect(error).toMatchObject({ type: 'minLength', message: 'short' })
  expect(error?.types).toEqual(criteriaMode === 'all' ? { minLength: 'short', pattern: 'digits' } : undefined)
})

it('빈 선택 필드는 길이와 패턴을 건너뛰지만 사용자 검증은 실행합니다', async () => {
  const validate = vi.fn(() => true)
  const form = createFormControl({ defaultValues: { name: '' } })
  form.register('name', { minLength: 3, pattern: /^\d+$/, validate })

  expect(await form.trigger('name')).toBe(true)

  expect(validate).toHaveBeenCalledTimes(1)
})

it('숫자 0은 비어 있는 값이 아니라 최소 범위 규칙으로 검사합니다', async () => {
  const form = createFormControl({ defaultValues: { amount: 0 } })
  form.register('amount', { required: true, min: { value: 1, message: 'positive' } })

  expect(await form.trigger('amount')).toBe(false)

  expect(form.getFieldState('amount').error?.type).toBe('min')
})

it('첫 사용자 검증이 실패하면 다음 검증은 호출하지 않습니다', async () => {
  const second = vi.fn(() => 'second')
  const form = createFormControl({ defaultValues: { name: 'Ada' } })
  form.register('name', { validate: { first: () => false, second } })

  await form.trigger('name')

  expect(second).not.toHaveBeenCalled()
  expect(form.getFieldState('name').error).toMatchObject({ type: 'first', message: '' })
})

it('전체 수집에서는 이름 붙인 사용자 검증을 모두 실행합니다', async () => {
  const second = vi.fn(() => 'second')
  const form = createFormControl({ defaultValues: { name: 'Ada' }, criteriaMode: 'all' })
  form.register('name', { validate: { first: () => false, second } })

  await form.trigger('name')

  expect(second).toHaveBeenCalledTimes(1)
  expect(form.getFieldState('name').error?.types).toEqual({ first: true, second: 'second' })
})

it('비동기 검증의 완료 결과를 기다려 필드 오류로 반영합니다', async () => {
  let finish!: (message: string) => void
  const response = new Promise<string>((resolve) => { finish = resolve })
  const form = createFormControl({ defaultValues: { name: 'Ada' } })
  form.register('name', { validate: () => response })
  const validation = form.trigger('name')

  finish('taken')

  expect(await validation).toBe(false)
  expect(form.getFieldState('name').error?.message).toBe('taken')
})

it('reset 이후 도착한 이전 검증 오류는 새 폼에 반영하지 않습니다', async () => {
  let finish!: (message: string) => void
  const response = new Promise<string>((resolve) => { finish = resolve })
  const form = createFormControl({ defaultValues: { name: 'Ada' } })
  form.register('name', { validate: () => response })
  const validation = form.trigger('name')

  form.reset({ name: 'Grace' })
  finish('old error')
  await validation

  expect(form.getValues('name')).toBe('Grace')
  expect(form.getFieldState('name').invalid).toBe(false)
})
