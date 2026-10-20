import { act, cleanup, render, renderHook } from '@testing-library/react'
import { useForm, useWatch, Watch } from 'react-hook-form'
import type { Control } from 'react-hook-form'
import { afterEach, expect, it } from 'vitest'

afterEach(cleanup)

it('useWatch는 같은 코어에서도 관련 있는 자식만 갱신합니다', () => {
  type Values = { name: string; city: string }
  const { result } = renderHook(() => useForm<Values>({ defaultValues: { name: 'Ada', city: 'Seoul' } }))
  const renders = { parent: 0, name: 0, city: 0 }
  function FieldValue({ name, control }: { name: keyof Values; control: Control<Values> }) {
    renders[name]++
    const value = useWatch({ control, name, exact: true })
    return <output aria-label={name}>{value}</output>
  }
  function Parent() {
    renders.parent++
    return <><FieldValue name="name" control={result.current.control} /><FieldValue name="city" control={result.current.control} /></>
  }
  const view = render(<Parent />)
  const baseline = { ...renders }

  act(() => result.current.setValue('name', 'Grace'))

  expect(view.getByLabelText('name').textContent).toBe('Grace')
  expect(renders.name).toBeGreaterThan(baseline.name)
  expect(renders.city).toBe(baseline.city)
  expect(renders.parent).toBe(baseline.parent)
})

it('exact 자식 구독도 부모 객체가 교체되면 새 값을 읽습니다', () => {
  type Values = { profile: { name: string } | null; profileName: string }
  const { result } = renderHook(() => {
    const form = useForm<Values>({ defaultValues: { profile: { name: 'Ada' }, profileName: '' } })
    const value = useWatch({ control: form.control, name: 'profile.name', exact: true })
    return { form, value }
  })

  act(() => result.current.form.setValue('profile', { name: 'Grace' }))
  expect(result.current.value).toBe('Grace')
  act(() => result.current.form.setValue('profile', null))

  expect(result.current.value).toBeUndefined()
})

it('compute 결과가 같으면 값이 바뀌어도 렌더를 추가하지 않습니다', () => {
  const { result } = renderHook(() => useForm({ defaultValues: { name: 'Ada' } }))
  let renders = 0
  function LongName() {
    renders++
    const value = useWatch({ control: result.current.control, name: 'name', compute: (name) => name.length >= 3 })
    return <output>{String(value)}</output>
  }
  const view = render(<LongName />)
  const baseline = renders

  act(() => result.current.setValue('name', 'Grace'))
  expect(renders).toBe(baseline)
  act(() => result.current.setValue('name', 'Al'))

  expect(renders).toBe(baseline + 1)
  expect(view.getByText('false')).toBeDefined()
})

it('이름이 바뀌면 null도 새 관찰값으로 반환합니다', () => {
  const { result, rerender } = renderHook(({ name }: { name: 'first' | 'second' }) => {
    const form = useForm<{ first: string | null; second: string | null }>({
      defaultValues: { first: 'Ada', second: null },
    })
    return useWatch({ control: form.control, name })
  }, { initialProps: { name: 'first' } })

  rerender({ name: 'second' })

  expect(result.current).toBeNull()
})

it('Watch는 names 순서대로 값을 render에 전달합니다', () => {
  const { result } = renderHook(() => useForm({ defaultValues: { name: 'Ada', age: 37 } }))
  const view = render(<Watch control={result.current.control} names={['name', 'age']} render={([name, age]) => (
    <output>{name}:{age}</output>
  )} />)

  act(() => result.current.setValue('age', 38))

  expect(view.getByText('Ada:38')).toBeDefined()
})
