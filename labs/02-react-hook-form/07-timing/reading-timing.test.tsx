import { cleanup, render } from '@testing-library/react'
import { createFormControl } from 'react-hook-form'
import { afterEach, expect, it, vi } from 'vitest'

afterEach(cleanup)

it('onBlur는 change에서 값을 저장하고 blur에서 검증합니다', async () => {
  const validate = vi.fn(() => true)
  const form = createFormControl({ defaultValues: { name: '' }, mode: 'onBlur' })
  const field = form.register('name', { validate })

  await field.onChange({ target: { name: 'name', value: 'Ada' }, type: 'change' })
  expect(form.getValues('name')).toBe('Ada')
  expect(validate).not.toHaveBeenCalled()
  await field.onBlur({ target: { name: 'name', value: 'Ada' }, type: 'blur' })

  expect(validate).toHaveBeenCalledTimes(1)
})

it('onTouched는 첫 blur 이후의 change도 검증합니다', async () => {
  const validate = vi.fn(() => true)
  const form = createFormControl({ defaultValues: { name: '' }, mode: 'onTouched' })
  const field = form.register('name', { validate })

  await field.onChange({ target: { name: 'name', value: 'A' }, type: 'change' })
  expect(validate).not.toHaveBeenCalled()
  await field.onBlur({ target: { name: 'name', value: 'A' }, type: 'blur' })
  await field.onChange({ target: { name: 'name', value: 'Ada' }, type: 'change' })

  expect(validate).toHaveBeenCalledTimes(2)
  expect(form.getFieldState('name').isTouched).toBe(true)
})

it('기본 모드는 제출 뒤 change에서 기존 오류를 다시 검사합니다', async () => {
  const validate = vi.fn((value: string) => value.length > 2 || 'short')
  const form = createFormControl({ defaultValues: { name: '' }, shouldFocusError: false })
  const field = form.register('name', { validate })
  await field.onChange({ target: { name: 'name', value: 'A' }, type: 'change' })
  expect(validate).not.toHaveBeenCalled()
  await form.handleSubmit(vi.fn())()
  expect(form.getFieldState('name').error?.message).toBe('short')

  await field.onChange({ target: { name: 'name', value: 'Ada' }, type: 'change' })

  expect(validate).toHaveBeenCalledTimes(2)
  expect(form.getFieldState('name').invalid).toBe(false)
})

it('수동 검증은 첫 오류 입력에 포커스를 주고 뒤의 오류로 옮기지 않습니다', async () => {
  const form = createFormControl({ defaultValues: { first: '', second: '' } })
  const view = render(<>
    <input aria-label="first" {...form.register('first', { required: true })} />
    <input aria-label="second" {...form.register('second', { required: true })} />
  </>)

  expect(await form.trigger(undefined, { shouldFocus: true })).toBe(false)

  expect(document.activeElement).toBe(view.getByLabelText('first'))
  expect(form.getFieldState('second').invalid).toBe(true)
})
