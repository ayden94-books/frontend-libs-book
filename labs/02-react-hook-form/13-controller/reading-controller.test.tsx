import { act, cleanup, render, renderHook } from '@testing-library/react'
import { Controller, useController, useForm } from 'react-hook-form'
import { afterEach, expect, it } from 'vitest'

afterEach(cleanup)

it('직접 전달한 값과 blur를 같은 코어의 dirty와 touched에 연결합니다', async () => {
  const { result } = renderHook(() => {
    const form = useForm({ defaultValues: { name: '' } })
    const controller = useController({ control: form.control, name: 'name' })
    void controller.fieldState.isDirty
    void controller.fieldState.isTouched
    return { form, ...controller }
  })

  await act(async () => { await result.current.field.onChange('Ada') })
  await act(async () => { await result.current.field.onBlur() })

  expect(result.current.field.value).toBe('Ada')
  expect(result.current.form.getValues('name')).toBe('Ada')
  expect(result.current.fieldState).toMatchObject({ isDirty: true, isTouched: true })
})

it('코어 reset은 제어 필드의 value도 새 기준값으로 바꿉니다', async () => {
  const { result } = renderHook(() => {
    const form = useForm({ defaultValues: { name: 'Ada' } })
    return { form, ...useController({ control: form.control, name: 'name' }) }
  })
  await act(async () => { await result.current.field.onChange('Grace') })

  act(() => result.current.form.reset({ name: 'Lin' }))

  expect(result.current.field.value).toBe('Lin')
})

it('Controller의 실제 ref는 수동 검증의 오류 포커스에 참여합니다', async () => {
  const { result } = renderHook(() => useForm({ defaultValues: { name: '' } }))
  const view = render(<Controller control={result.current.control} name="name" rules={{ required: true }}
    render={({ field }) => <input aria-label="controlled" {...field} />} />)

  await act(async () => { await result.current.trigger('name', { shouldFocus: true }) })

  expect(document.activeElement).toBe(view.getByLabelText('controlled'))
})

it.each([false, true])('제어 필드의 shouldUnregister=%s는 언마운트 뒤 값 보존을 결정합니다', (shouldUnregister) => {
  const { result } = renderHook(() => useForm({ defaultValues: { name: 'Ada' } }))
  const view = render(<Controller control={result.current.control} name="name" shouldUnregister={shouldUnregister}
    render={({ field }) => <input {...field} />} />)

  view.unmount()

  expect(result.current.getValues('name')).toBe(shouldUnregister ? undefined : 'Ada')
})
