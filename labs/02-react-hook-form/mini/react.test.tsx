import { memo, useState } from 'react'
import { act, cleanup, fireEvent, render, renderHook } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { useFieldArray, useForm, useWatch } from 'react-hook-form'
import { createMiniControl } from './createMiniControl'
import type { MiniControl } from './createMiniControl'
import { useMiniController, useMiniFieldArray, useMiniForm, useMiniFormState, useMiniWatch } from './useMiniForm'

afterEach(cleanup)

it('keystrokes: controlled vs uncontrolled -> three parent renders vs zero', () => {
  const renders = { controlled: 0, mini: 0, real: 0 }
  function Controlled() {
    renders.controlled++
    const [value, setValue] = useState('')
    return <input aria-label="controlled" value={value} onChange={(event) => setValue(event.target.value)} />
  }
  function Mini() {
    renders.mini++
    const { register } = useMiniForm()
    return <input aria-label="mini" {...register('name')} />
  }
  function Real() {
    renders.real++
    const { register } = useForm()
    return <input aria-label="real" {...register('name')} />
  }
  const view = render(<><Controlled /><Mini /><Real /></>)
  const baseline = { ...renders }

  for (const label of ['controlled', 'mini', 'real']) {
    for (const value of ['a', 'ab', 'abc']) {
      fireEvent.change(view.getByLabelText(label), { target: { value } })
    }
  }

  expect({
    controlled: renders.controlled - baseline.controlled,
    mini: renders.mini - baseline.mini,
    real: renders.real - baseline.real,
  }).toEqual({ controlled: 3, mini: 0, real: 0 })
})

it('formState: only isDirty read -> rerenders only on clean/dirty boundary', () => {
  const control = createMiniControl({ defaultValues: { name: '' } })
  let dirtyRenders = 0
  let errorsRenders = 0
  function Dirty() {
    dirtyRenders++
    return <output>{String(useMiniFormState(control).isDirty)}</output>
  }
  function Errors() {
    errorsRenders++
    return <output>{JSON.stringify(useMiniFormState(control).errors)}</output>
  }
  render(<><Dirty /><Errors /></>)
  const baseline = [dirtyRenders, errorsRenders]

  act(() => { control.setValue('name', 'a', { shouldDirty: true }) })
  act(() => { control.setValue('name', 'ab', { shouldDirty: true }) })
  act(() => { control.setValue('name', '', { shouldDirty: true }) })

  expect([dirtyRenders - baseline[0], errorsRenders - baseline[1]]).toEqual([2, 0])
})

it('useWatch: child path changes -> parent subscription receives current object', () => {
  const mini = createMiniControl({ defaultValues: { user: { name: 'Ada' } } })
  const local = renderHook(() => useMiniWatch(mini, 'user'))
  const real = renderHook(() => {
    const form = useForm({ defaultValues: { user: { name: 'Ada' } } })
    return { form, value: useWatch({ control: form.control, name: 'user' }) }
  })

  act(() => { mini.setValue('user.name', 'Grace'); real.result.current.form.setValue('user.name', 'Grace') })

  expect(local.result.current).toEqual(real.result.current.value)
  expect(local.result.current).toEqual({ name: 'Grace' })
})

it('exact watch: child event ignored but ancestor replacement updates child', () => {
  const control = createMiniControl({ defaultValues: { user: { name: 'Ada' } } })
  const parent = renderHook(() => useMiniWatch(control, 'user', true))
  const child = renderHook(() => useMiniWatch(control, 'user.name', true))

  act(() => { control.setValue('user.name', 'Grace') })
  expect(parent.result.current).toEqual({ name: 'Ada' })
  expect(child.result.current).toBe('Grace')
  act(() => { control.setValue('user', { name: 'Lin' }) })

  expect(child.result.current).toBe('Lin')
})

it('watch vs useWatch: same edit -> root subscription vs isolated child rerender', () => {
  let parentRenders = 0
  let childRenders = 0
  let control!: MiniControl
  const Child = memo(function Child({ form }: { form: MiniControl }) {
    childRenders++
    return <output>{String(useMiniWatch(form, 'name'))}</output>
  })
  function App() {
    parentRenders++
    const form = useMiniForm({ defaultValues: { name: '' } })
    control = form.control
    return <Child form={control} />
  }
  render(<App />)
  const before = [parentRenders, childRenders]

  act(() => { control.setValue('name', 'Ada') })

  expect([parentRenders - before[0], childRenders - before[1]]).toEqual([0, 1])
  cleanup()
  let watchedRenders = 0
  function RootWatch() {
    watchedRenders++
    const form = useMiniForm({ defaultValues: { name: '' } })
    control = form.control
    return <output>{String(form.watch('name'))}</output>
  }
  render(<RootWatch />)
  const baseline = watchedRenders
  act(() => { control.setValue('name', 'Ada') })
  expect(watchedRenders - baseline).toBe(1)
})

it('controller: fake custom UI -> same core value blur and focus contract', async () => {
  const control = createMiniControl({ defaultValues: { name: '' } })
  function FakeInput({ text, onTextChange, onLeave, inputRef }: {
    text: string; onTextChange(value: string): unknown; onLeave(): unknown;
    inputRef(ref: HTMLInputElement | null): void;
  }) {
    return <input aria-label="custom" ref={inputRef} value={text}
      onChange={(event) => { onTextChange(event.target.value) }} onBlur={() => { onLeave() }} />
  }
  function Field() {
    const { field } = useMiniController(control, 'name', { required: 'required' })
    return <FakeInput text={String(field.value ?? '')} onTextChange={field.onChange} onLeave={field.onBlur} inputRef={field.ref} />
  }
  const view = render(<Field />)
  const input = view.getByLabelText('custom')

  fireEvent.change(input, { target: { value: 'Ada' } })
  fireEvent.blur(input)

  expect(control.getValues('name')).toBe('Ada')
  expect(control.getState().touchedFields).toEqual({ name: true })
  act(() => { control.setValue('name', '') })
  await act(async () => { await control.handleSubmit(() => {})() })
  expect(document.activeElement).toBe(input)
})

it('field array: append move swap update remove -> IDs follow rows except replacement', () => {
  const control = createMiniControl({ defaultValues: { users: [{ name: 'A' }, { name: 'B' }] } })
  const { result } = renderHook(() => useMiniFieldArray(control, 'users'))
  const [a, b] = result.current.fields.map((field) => field.id)

  act(() => { result.current.append({ name: 'C' }) })
  const c = result.current.fields[2].id
  act(() => { result.current.move(0, 2) })
  expect(result.current.fields.map((field) => field.id)).toEqual([b, c, a])
  act(() => { result.current.swap(0, 1) })
  expect(result.current.fields.map((field) => field.id)).toEqual([c, b, a])
  act(() => { result.current.update(1, { name: 'B2' }) })
  expect(result.current.fields[1].id).not.toBe(b)
  act(() => { result.current.remove(0) })
  act(() => { result.current.insert(0, { name: 'D' }) })

  expect(control.getValues('users')).toEqual([{ name: 'D' }, { name: 'B2' }, { name: 'A' }])
  expect(result.current.fields[2].id).toBe(a)
})

it('real field array: move keeps ID while update replaces ID -> mini identity policy agrees', () => {
  const real = renderHook(() => {
    const form = useForm({ defaultValues: { users: [{ name: 'A' }, { name: 'B' }] } })
    return useFieldArray({ control: form.control, name: 'users' })
  })
  const firstId = real.result.current.fields[0].id

  act(() => { real.result.current.move(0, 1) })
  expect(real.result.current.fields[1].id).toBe(firstId)
  act(() => { real.result.current.update(1, { name: 'A2' }) })

  expect(real.result.current.fields[1].id).not.toBe(firstId)
})

it('field array: identical replacement -> new row identity is still rendered', () => {
  const control = createMiniControl({ defaultValues: { users: [{ name: 'A' }] } })
  const { result } = renderHook(() => useMiniFieldArray(control, 'users'))
  const original = result.current.fields[0].id

  act(() => { result.current.update(0, { name: 'A' }) })

  expect(result.current.fields[0].id).not.toBe(original)
  expect(control.getValues('users')).toEqual([{ name: 'A' }])
})

it('nested field array: dynamic children -> registered input and values stay aligned', () => {
  const control = createMiniControl({ defaultValues: { groups: [{ users: [{ name: 'A' }] }] } })
  function Users() {
    const array = useMiniFieldArray(control, 'groups.0.users')
    return <><button onClick={() => array.append({ name: 'B' })}>add</button>
      <button onClick={() => array.remove(0)}>remove</button>
      {array.fields.map((field, index) => <input key={field.id} aria-label={`user-${index}`} {...control.register(`groups.0.users.${index}.name`)} />)}
    </>
  }
  const view = render(<Users />)

  fireEvent.click(view.getByText('add'))
  fireEvent.change(view.getByLabelText('user-1'), { target: { value: 'Grace' } })
  fireEvent.click(view.getByText('remove'))

  expect((view.getByLabelText('user-0') as HTMLInputElement).value).toBe('Grace')
  expect(control.getValues('groups.0.users')).toEqual([{ name: 'Grace' }])
})
