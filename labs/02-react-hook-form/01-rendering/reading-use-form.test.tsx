import { useState } from 'react'
import { act, cleanup, fireEvent, render, renderHook } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { useForm } from 'react-hook-form'

afterEach(cleanup)

it('비제어 입력은 표시값을 바꾸면서 구독하지 않은 폼 루트를 다시 렌더하지 않습니다', () => {
  const renders = { controlled: 0, registered: 0 }
  function Controlled() {
    renders.controlled++
    const [value, setValue] = useState('')
    return <input aria-label="controlled" value={value} onChange={(event) => setValue(event.target.value)} />
  }
  function Registered() {
    renders.registered++
    const { register } = useForm({ defaultValues: { name: '' } })
    return <input aria-label="registered" {...register('name')} />
  }
  const view = render(<><Controlled /><Registered /></>)
  const baseline = { ...renders }

  for (const label of ['controlled', 'registered']) {
    for (const value of ['a', 'ab', 'abc']) {
      fireEvent.change(view.getByLabelText(label), { target: { value } })
    }
  }

  expect(renders.controlled - baseline.controlled).toBe(3)
  expect(renders.registered - baseline.registered).toBe(0)
  expect(view.getByLabelText('registered')).toHaveProperty('value', 'abc')
})

it('재렌더 뒤에도 같은 control과 입력값을 유지합니다', () => {
  const { result, rerender } = renderHook(() => useForm({ defaultValues: { name: 'Ada' } }))
  const control = result.current.control
  act(() => result.current.setValue('name', 'Grace'))

  rerender()

  expect(result.current.control).toBe(control)
  expect(result.current.getValues('name')).toBe('Grace')
})
