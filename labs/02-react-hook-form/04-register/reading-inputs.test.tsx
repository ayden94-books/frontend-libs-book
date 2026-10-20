import { cleanup, fireEvent, render, renderHook } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { createFormControl, useForm } from 'react-hook-form'

afterEach(cleanup)

it('숫자 입력은 숫자로 수집하고 빈 문자열은 NaN으로 구분합니다', () => {
  const { result } = renderHook(() => useForm<{ amount: number }>({ defaultValues: { amount: 0 } }))
  const view = render(<input aria-label="amount" type="number" {...result.current.register('amount', { valueAsNumber: true })} />)
  const input = view.getByLabelText('amount')

  fireEvent.change(input, { target: { value: '42' } })
  expect(result.current.getValues('amount')).toBe(42)
  fireEvent.change(input, { target: { value: '' } })

  expect(Number.isNaN(result.current.getValues('amount'))).toBe(true)
  expect(input).toHaveProperty('value', '')
})

it('값 속성이 없는 단일 체크박스는 boolean을 수집합니다', () => {
  const { result } = renderHook(() => useForm({ defaultValues: { agreed: false } }))
  const view = render(<input type="checkbox" {...result.current.register('agreed')} />)

  fireEvent.click(view.getByRole('checkbox'))

  expect(result.current.getValues('agreed')).toBe(true)
})

it('같은 이름의 체크박스들은 선택된 문자열 배열을 수집합니다', () => {
  const { result } = renderHook(() => useForm({ defaultValues: { fruits: [] as string[] } }))
  const view = render(<>
    <input aria-label="apple" type="checkbox" value="apple" {...result.current.register('fruits')} />
    <input aria-label="pear" type="checkbox" value="pear" {...result.current.register('fruits')} />
  </>)

  fireEvent.click(view.getByLabelText('apple'))
  fireEvent.click(view.getByLabelText('pear'))
  fireEvent.click(view.getByLabelText('apple'))

  expect(result.current.getValues('fruits')).toEqual(['pear'])
})

it('라디오는 선택한 하나의 값을 수집합니다', () => {
  const { result } = renderHook(() => useForm<{ plan: string | null }>({ defaultValues: { plan: null } }))
  const view = render(<>
    <input aria-label="basic" type="radio" value="basic" {...result.current.register('plan')} />
    <input aria-label="pro" type="radio" value="pro" {...result.current.register('plan')} />
  </>)

  fireEvent.click(view.getByLabelText('pro'))

  expect(result.current.getValues('plan')).toBe('pro')
})

it('다중 선택은 선택된 option들의 값 배열을 수집합니다', () => {
  const { result } = renderHook(() => useForm({ defaultValues: { choices: [] as string[] } }))
  const view = render(<select multiple aria-label="choices" {...result.current.register('choices')}>
    <option value="a">A</option><option value="b">B</option>
  </select>)
  const select = view.container.querySelector('select')
  if (!select) {
    throw new Error('선택 입력을 찾지 못했습니다')
  }
  select.options[0].selected = true
  select.options[1].selected = true

  fireEvent.change(select)

  expect(result.current.getValues('choices')).toEqual(['a', 'b'])
})

it('파일 입력은 문자열 대신 파일 목록을 읽습니다', () => {
  const { result } = renderHook(() => useForm<{ attachment: FileList }>())
  const view = render(<input aria-label="file" type="file" {...result.current.register('attachment')} />)
  const file = new File(['content'], 'note.txt', { type: 'text/plain' })

  fireEvent.change(view.getByLabelText('file'), { target: { files: [file] } })

  expect(result.current.getValues('attachment')[0]).toBe(file)
})

it('다시 등록하면서 빠진 검증 규칙은 남지 않습니다', async () => {
  const form = createFormControl({ defaultValues: { name: '' } })
  form.register('name', { required: true })
  expect(await form.trigger('name')).toBe(false)

  form.register('name')

  expect(await form.trigger('name')).toBe(true)
})
