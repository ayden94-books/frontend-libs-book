import { createFormControl } from 'react-hook-form'
import { expect, it, vi } from 'vitest'

it('생성자를 따로 호출한 폼은 값을 공유하지 않습니다', () => {
  const first = createFormControl({ defaultValues: { name: 'Ada' } })
  const second = createFormControl({ defaultValues: { name: 'Ada' } })
  const stop = first.subscribe({ formState: { values: true }, callback: vi.fn() })

  first.setValue('name', 'Grace')

  expect(first.getValues('name')).toBe('Grace')
  expect(second.getValues('name')).toBe('Ada')
  stop()
})

it('값 구독은 변경을 동기적으로 받고 해제 뒤에는 받지 않습니다', () => {
  const form = createFormControl({ defaultValues: { name: '' } })
  const received: string[] = []
  const stop = form.subscribe({
    formState: { values: true },
    callback: ({ values }) => received.push(values.name),
  })

  form.setValue('name', 'Ada')
  expect(received).toEqual(['Ada'])
  stop()
  stop()
  form.setValue('name', 'Grace')

  expect(received).toEqual(['Ada'])
})

it('같은 내용을 다시 설정하면 값 변화 알림을 추가하지 않습니다', () => {
  const form = createFormControl({ defaultValues: { profile: { name: 'Ada' } } })
  const listener = vi.fn()
  const stop = form.subscribe({ formState: { values: true }, callback: listener })

  form.setValue('profile', { name: 'Ada' })

  expect(listener).not.toHaveBeenCalled()
  stop()
})

it('DOM 없이도 오류를 설정하고 전체 오류를 지울 수 있습니다', () => {
  const form = createFormControl<{ name: string; city: string }>()
  form.setError('name', { type: 'server' })
  form.setError('city', { type: 'server' })

  form.clearErrors()

  expect(form.getFieldState('name').invalid).toBe(false)
  expect(form.getFieldState('city').invalid).toBe(false)
})
