import { act, cleanup, fireEvent, render, renderHook } from '@testing-library/react'
import { useFieldArray, useForm } from 'react-hook-form'
import { afterEach, expect, it } from 'vitest'

afterEach(cleanup)

it('move는 값과 ID와 오류와 touched를 같은 행의 새 위치로 옮깁니다', () => {
  const { result } = renderHook(() => {
    const form = useForm({ defaultValues: { users: [{ name: 'Ada' }, { name: 'Grace' }] } })
    const array = useFieldArray({ control: form.control, name: 'users' })
    array.fields.forEach((_, index) => form.register(`users.${index}.name`))
    void form.formState.errors
    void form.formState.touchedFields
    return { form, array }
  })
  const ids = result.current.array.fields.map((field) => field.id)
  act(() => {
    result.current.form.setError('users.1.name', { type: 'server', message: 'second' })
    result.current.form.setValue('users.1.name', 'Grace', { shouldTouch: true })
  })

  act(() => result.current.array.move(1, 0))

  expect(result.current.form.getValues('users')).toEqual([{ name: 'Grace' }, { name: 'Ada' }])
  expect(result.current.array.fields.map((field) => field.id)).toEqual([ids[1], ids[0]])
  expect(result.current.form.getFieldState('users.0.name')).toMatchObject({ isTouched: true, error: { message: 'second' } })
  expect(result.current.form.getFieldState('users.1.name')).toMatchObject({ isTouched: false, invalid: false })
})

it('update는 대상 행의 ID만 새로 만들고 제출값에는 생성 ID를 넣지 않습니다', async () => {
  const { result } = renderHook(() => {
    const form = useForm({ defaultValues: { users: [{ name: 'Ada' }, { name: 'Grace' }] } })
    return { form, array: useFieldArray({ control: form.control, name: 'users' }) }
  })
  const ids = result.current.array.fields.map((field) => field.id)

  act(() => result.current.array.update(0, { name: 'Lin' }))

  expect(result.current.array.fields[0].id).not.toBe(ids[0])
  expect(result.current.array.fields[1].id).toBe(ids[1])
  let submitted: unknown
  await act(async () => {
    await result.current.form.handleSubmit((values) => { submitted = values })()
  })
  expect(submitted).toEqual({ users: [{ name: 'Lin' }, { name: 'Grace' }] })
})

it('추가와 삽입은 새 ID를 만들고 교환과 삭제는 남은 ID를 보존합니다', () => {
  const { result } = renderHook(() => {
    const form = useForm({ defaultValues: { users: [{ name: 'Ada' }] } })
    return { form, array: useFieldArray({ control: form.control, name: 'users' }) }
  })
  const firstId = result.current.array.fields[0].id
  act(() => result.current.array.append({ name: 'Grace' }, { shouldFocus: false }))
  const secondId = result.current.array.fields[1].id
  act(() => result.current.array.insert(1, { name: 'Lin' }, { shouldFocus: false }))
  const insertedId = result.current.array.fields[1].id
  expect(new Set([firstId, secondId, insertedId]).size).toBe(3)

  act(() => result.current.array.swap(0, 2))
  expect(result.current.array.fields.map((field) => field.id)).toEqual([secondId, insertedId, firstId])
  act(() => result.current.array.remove(1))

  expect(result.current.array.fields.map((field) => field.id)).toEqual([secondId, firstId])
  expect(result.current.form.getValues('users')).toEqual([{ name: 'Grace' }, { name: 'Ada' }])
})

it('실제 비제어 입력도 이동 뒤 올바른 행의 값과 DOM을 유지합니다', () => {
  function Form() {
    const { control, register } = useForm({ defaultValues: { users: [{ name: 'Ada' }, { name: 'Grace' }] } })
    const { fields, move } = useFieldArray({ control, name: 'users' })
    return <>
      {fields.map((field, index) => <input key={field.id} aria-label={`row-${index}`} {...register(`users.${index}.name`)} />)}
      <button type="button" onClick={() => move(1, 0)}>move</button>
    </>
  }
  const view = render(<Form />)
  const second = view.getByLabelText('row-1')
  fireEvent.change(second, { target: { value: 'Lin' } })

  fireEvent.click(view.getByText('move'))

  expect(view.getByLabelText('row-0')).toBe(second)
  expect(view.getByLabelText('row-0')).toHaveProperty('value', 'Lin')
  expect(view.getByLabelText('row-1')).toHaveProperty('value', 'Ada')
})

it('배열 root 오류는 행 오류를 지워도 유지됩니다', async () => {
  const { result } = renderHook(() => {
    const form = useForm({ defaultValues: { users: [{ name: '' }] } })
    const array = useFieldArray({ control: form.control, name: 'users', rules: { minLength: { value: 2, message: 'two rows' } } })
    form.register('users.0.name', { required: 'name' })
    void form.formState.errors
    return { form, array }
  })
  await act(async () => { await result.current.form.trigger() })
  expect(result.current.form.formState.errors.users?.root?.message).toBe('two rows')

  act(() => result.current.form.clearErrors('users.0.name'))

  expect(result.current.form.formState.errors.users?.root?.message).toBe('two rows')
})
