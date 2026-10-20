import { act, cleanup, render, renderHook } from '@testing-library/react'
import { useForm, useFormState } from 'react-hook-form'
import type { Control } from 'react-hook-form'
import { afterEach, expect, it } from 'vitest'

afterEach(cleanup)

type Values = { name: string; city: string }

it('errors만 읽은 화면은 dirty 변화에 다시 렌더하지 않습니다', () => {
  const { result } = renderHook(() => useForm<Values>({ defaultValues: { name: '', city: '' } }))
  const renders = { errors: 0, dirty: 0 }
  function Errors({ control }: { control: Control<Values> }) {
    renders.errors++
    const { errors } = useFormState({ control })
    return <output aria-label="error">{errors.name?.message}</output>
  }
  function Dirty({ control }: { control: Control<Values> }) {
    renders.dirty++
    const { dirtyFields } = useFormState({ control })
    return <output aria-label="dirty">{String(!!dirtyFields.name)}</output>
  }
  const view = render(<><Errors control={result.current.control} /><Dirty control={result.current.control} /></>)
  const baseline = { ...renders }

  act(() => result.current.setValue('name', 'Ada', { shouldDirty: true }))

  expect(renders.errors).toBe(baseline.errors)
  expect(renders.dirty).toBeGreaterThan(baseline.dirty)
  expect(view.getByLabelText('dirty').textContent).toBe('true')
  act(() => result.current.setError('name', { type: 'server', message: 'taken' }))
  expect(view.getByLabelText('error').textContent).toBe('taken')
})

it('이름을 지정한 오류 구독은 형제 오류를 건너뛰고 자기 오류의 해제는 받습니다', () => {
  const { result } = renderHook(() => useForm<Values>())
  let renders = 0
  function NameError() {
    renders++
    const { errors } = useFormState({ control: result.current.control, name: 'name', exact: true })
    return <output>{errors.name?.message ?? 'clear'}</output>
  }
  const view = render(<NameError />)
  const baseline = renders

  act(() => result.current.setError('city', { type: 'server', message: 'city error' }))
  expect(renders).toBe(baseline)
  act(() => result.current.setError('name', { type: 'server', message: 'taken' }))
  expect(view.getByText('taken')).toBeDefined()
  act(() => result.current.clearErrors('name'))

  expect(view.getByText('clear')).toBeDefined()
  const beforeUnmount = renders
  view.unmount()
  act(() => result.current.setError('name', { type: 'server' }))
  expect(renders).toBe(beforeUnmount)
})
