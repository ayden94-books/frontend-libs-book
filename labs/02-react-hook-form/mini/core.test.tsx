import { act, cleanup, fireEvent, render, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useForm } from 'react-hook-form'
import { createMiniControl } from './createMiniControl'
import { createSubject } from './createSubject'
import { getValueAs, readField, writeField } from './fieldValue'
import { useMiniForm } from './useMiniForm'

afterEach(cleanup)

describe('core', () => {
  it('subject: unsubscribe during delivery -> current snapshot finishes', () => {
    const subject = createSubject<number>()
    const later = vi.fn()
    let remove = () => {}
    subject.subscribe(() => remove())
    remove = subject.subscribe(later)

    subject.next(1)
    subject.next(2)

    expect(later.mock.calls).toEqual([[1]])
  })

  it('values: nested writes -> independent default and returned snapshots', () => {
    const defaults = { user: { name: 'Ada' } }
    const control = createMiniControl({ defaultValues: defaults })

    control.setValue('user.name', 'Grace', { shouldDirty: true })
    const snapshot = control.getValues() as typeof defaults
    snapshot.user.name = 'mutated'

    expect(control.getValues('user.name')).toBe('Grace')
    expect(defaults.user.name).toBe('Ada')
    expect(control.getState().dirtyFields).toEqual({ user: { name: true } })
  })

  it('setValue: no flags -> value changes without dirty or touched bookkeeping', () => {
    const control = createMiniControl({ defaultValues: { name: 'Ada' } })

    control.setValue('name', 'Grace')

    expect(control.getValues('name')).toBe('Grace')
    expect(control.getState()).toMatchObject({ isDirty: false, dirtyFields: {}, touchedFields: {} })
  })

  it('dirty/reset: same input sequence -> public RHF and mini agree', () => {
    const real = renderHook(() => {
      const form = useForm({ defaultValues: { user: { name: 'Ada' } } })
      void form.formState.isDirty
      return form
    })
    const mini = createMiniControl({ defaultValues: { user: { name: 'Ada' } } })
    real.result.current.register('user.name')
    mini.register('user.name')

    for (const name of ['Grace', 'Ada']) {
      act(() => { real.result.current.setValue('user.name', name, { shouldDirty: true }) })
      mini.setValue('user.name', name, { shouldDirty: true })
      expect(mini.getValues()).toEqual(real.result.current.getValues())
      expect(mini.getState().isDirty).toBe(real.result.current.formState.isDirty)
    }
    act(() => { real.result.current.reset({ user: { name: 'Lin' } }) })
    mini.reset({ user: { name: 'Lin' } })

    expect(mini.getValues()).toEqual(real.result.current.getValues())
    expect(mini.getState().isDirty).toBe(false)
  })

  it('resetField: updated baseline -> DOM and state reset together', async () => {
    const control = createMiniControl({ defaultValues: { user: { name: 'Ada' } } })
    const registration = control.register('user.name', { required: 'name required' })
    const input = document.createElement('input')
    registration.ref(input)
    control.setValue('user.name', '', { shouldDirty: true, shouldTouch: true })
    await control.trigger()

    control.resetField('user.name', { defaultValue: 'Grace' })

    expect(input.value).toBe('Grace')
    expect(control.getDefaultValues()).toEqual({ user: { name: 'Grace' } })
    expect(control.getState()).toMatchObject({ isDirty: false, errors: {}, touchedFields: {}, dirtyFields: {} })
  })

  it('reset: keepDefaultValues -> new values remain dirty against old baseline', () => {
    const control = createMiniControl({ defaultValues: { name: 'Ada' } })

    control.reset({ name: 'Grace' }, { keepDefaultValues: true })

    expect(control.getDefaultValues()).toEqual({ name: 'Ada' })
    expect(control.getState().isDirty).toBe(true)
  })

  it('register: one-character event -> stored value changes and focus reaches first error', async () => {
    const control = createMiniControl({ defaultValues: { name: '', city: '' } })
    const name = control.register('name', { required: 'required' })
    const city = control.register('city', { required: 'required' })
    const view = render(<><input aria-label="name" {...name} /><input aria-label="city" {...city} /></>)
    const submitted = vi.fn()

    await act(async () => { await control.handleSubmit(submitted)() })

    expect(document.activeElement).toBe(view.getByLabelText('name'))
    expect(submitted).not.toHaveBeenCalled()
    fireEvent.change(view.getByLabelText('name'), { target: { value: 'A' } })
    expect(control.getValues('name')).toBe('A')
  })

  it('onTouched: first change skipped then blur and later change validate', async () => {
    const validate = vi.fn(() => true)
    const control = createMiniControl({ mode: 'onTouched' })
    const field = control.register('name', { validate })

    await field.onChange({ target: { value: 'A' } })
    expect(validate).toHaveBeenCalledTimes(0)
    await field.onBlur()
    await field.onChange({ target: { value: 'B' } })

    expect(validate).toHaveBeenCalledTimes(2)
  })

  it('async validation: older promise completes last -> cannot replace newer result', async () => {
    let resolveOld!: (value: string) => void
    const oldResult = new Promise<string>((resolve) => { resolveOld = resolve })
    const control = createMiniControl()
    control.register('name', { validate: (value) => value === 'old' ? oldResult : true })
    control.setValue('name', 'old')
    const older = control.trigger('name')
    control.setValue('name', 'new')
    await control.trigger('name')

    resolveOld('stale error')
    await older

    expect(control.getState().errors).toEqual({})
    expect(control.getState().isValidating).toBe(false)
  })

  it('reset: pending validation -> old errors are discarded', async () => {
    let finish!: (value: string) => void
    const pending = new Promise<string>((resolve) => { finish = resolve })
    const control = createMiniControl({ defaultValues: { name: 'A' } })
    control.register('name', { validate: () => pending })
    const validation = control.trigger()

    control.reset()
    finish('old error')
    await validation

    expect(control.getState()).toMatchObject({ errors: {}, isValidating: false })
  })

  it('submit: rejected callback -> submitting flag clears and rejection propagates', async () => {
    const control = createMiniControl()

    await expect(control.handleSubmit(async () => { throw new Error('offline') })()).rejects.toThrow('offline')

    expect(control.getState()).toMatchObject({ isSubmitting: false, submitCount: 1 })
  })

  it('useMiniForm: parent rerender -> control identity and edits survive', () => {
    const { result, rerender } = renderHook(() => useMiniForm({ defaultValues: { name: 'Ada' } }))
    const first = result.current.control
    act(() => { result.current.setValue('name', 'Grace') })

    rerender()

    expect(result.current.control).toBe(first)
    expect(result.current.getValues('name')).toBe('Grace')
  })

  it('array move: row errors and touched move while array root survives', async () => {
    const control = createMiniControl({
      defaultValues: { users: [{ name: 'A' }, { name: 'B' }] },
      resolver: async (values) => ({
        values,
        errors: { users: Object.assign([undefined, { name: { type: 'custom' } }], { root: { type: 'minLength' } }) },
      }),
    })
    control.setValue('users.1.name', 'B', { shouldTouch: true })
    await control.trigger()

    control.replaceArray('users', [{ name: 'B' }, { name: 'A' }], [1, 0])

    expect(control.getState().touchedFields).toEqual({ users: [{ name: true }, undefined] })
    expect(control.getState().errors).toMatchObject({
      users: { 0: { name: { type: 'custom' } }, root: { type: 'minLength' } },
    })
  })
})

describe('field values', () => {
  it('conversion: number date and custom -> precedence matches source', () => {
    expect(getValueAs('', { valueAsNumber: true })).toBeNaN()
    expect(getValueAs('42', { valueAsNumber: true, setValueAs: () => 99 })).toBe(42)
    expect(getValueAs('2000-01-01', { valueAsDate: true })).toEqual(new Date('2000-01-01'))
    expect(getValueAs(' A ', { setValueAs: (value) => String(value).trim() })).toBe('A')
    expect(getValueAs(undefined, { valueAsNumber: true })).toBeUndefined()
  })

  it('checkbox: boolean explicit value and grouped defaults -> distinct shapes', () => {
    const checkbox = document.createElement('input')
    checkbox.type = 'checkbox'
    checkbox.checked = true
    expect(readField([checkbox], {}, false)).toBe(true)
    checkbox.value = 'A'
    expect(readField([checkbox], {}, false)).toBe('A')
    expect(readField([checkbox], {}, true)).toEqual(['A'])
    checkbox.disabled = true
    expect(readField([checkbox], {}, true)).toEqual([])
  })

  it('radio: disabled selection -> excluded from selected value', () => {
    const first = document.createElement('input')
    first.type = 'radio'; first.value = 'A'; first.checked = true; first.disabled = true
    const second = document.createElement('input')
    second.type = 'radio'; second.value = 'B'; second.checked = true

    expect(readField([first, second], {}, false)).toBe('B')
  })

  it('multiple select: selected options -> array read and write', () => {
    const select = document.createElement('select')
    select.multiple = true
    select.add(new Option('A', 'a'))
    select.add(new Option('B', 'b'))

    writeField([select], ['b'])

    expect(readField([select], {}, false)).toEqual(['b'])
  })

  it('file: files read -> file list retained while reset only clears value', () => {
    const input = document.createElement('input')
    input.type = 'file'
    const files = input.files

    expect(readField([input], {}, false)).toBe(files)
    writeField([input], 'forbidden-path')

    expect(input.value).toBe('')
  })

  it('register: valueAsNumber on actual input -> submitted numeric value', async () => {
    const control = createMiniControl()
    const field = control.register('age', { valueAsNumber: true })
    const view = render(<input aria-label="age" {...field} />)
    fireEvent.change(view.getByLabelText('age'), { target: { value: '42' } })

    expect(control.getValues('age')).toBe(42)
    fireEvent.change(view.getByLabelText('age'), { target: { value: '' } })
    expect(control.getValues('age')).toBeNaN()
  })
})
