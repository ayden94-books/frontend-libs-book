import { describe, expect, it, vi } from 'vitest'
import sourceValidate from '../../../sources/react-hook-form/src/logic/validateField'
import { shouldValidate, validateField } from './validation'

describe('validation', () => {
  it.each([
    ['', { required: 'required' }, 'required'],
    [2, { min: 3 }, 'min'],
    [9, { max: 5 }, 'max'],
    ['a', { minLength: 2 }, 'minLength'],
    ['abcd', { maxLength: 3 }, 'maxLength'],
    ['abc', { pattern: /^[0-9]+$/ }, 'pattern'],
  ] as const)('validateField: %s -> matching rule type', async (value, rules, type) => {
    expect((await validateField(value, rules, {}))?.type).toBe(type)
  })

  it('criteriaMode all: length pattern and custom -> first type plus complete types', async () => {
    const rules = { minLength: { value: 3, message: 'short' }, pattern: { value: /^\d+$/, message: 'digits' }, validate: () => 'custom' }
    const values = { name: 'a' }
    const ref = document.createElement('input')
    ref.value = 'a'

    const mini = await validateField('a', rules, values, 'all')
    const real = await sourceValidate({ _f: { name: 'name', ref, mount: true, ...rules } }, new Set(), values, true)

    expect(mini).toEqual({ type: real.name?.type, message: real.name?.message, types: real.name?.types })
  })

  it('validate object: first failure -> later validator skipped unless all', async () => {
    const second = vi.fn(() => 'second')
    const rules = { validate: { first: () => false, second } }

    await validateField('x', rules, {})
    expect(second).not.toHaveBeenCalled()
    const all = await validateField('x', rules, {}, 'all')

    expect(all?.types).toEqual({ first: true, second: 'second' })
  })

  it('async validator: explicit promise completion -> awaited result', async () => {
    let finish!: (message: string) => void
    const result = new Promise<string>((resolve) => { finish = resolve })
    const validation = validateField('name', { validate: () => result }, {})

    finish('taken')

    expect(await validation).toEqual({ type: 'validate', message: 'taken' })
  })

  it('optional empty string: range and pattern -> skipped while validate still runs', async () => {
    const validate = vi.fn(() => true)

    expect(await validateField('', { minLength: 3, pattern: /^\d+$/, validate }, {})).toBeUndefined()

    expect(validate).toHaveBeenCalledTimes(1)
  })

  it('mode/reValidateMode: submit boundary -> changes active event policy', () => {
    expect(shouldValidate('onSubmit', 'change', false, false, 'onChange')).toBe(false)
    expect(shouldValidate('onSubmit', 'change', false, true, 'onChange')).toBe(true)
    expect(shouldValidate('onTouched', 'blur', false, false, 'onChange')).toBe(true)
    expect(shouldValidate('onTouched', 'change', true, false, 'onChange')).toBe(true)
    expect(shouldValidate('all', 'blur', false, true, 'onChange')).toBe(true)
  })
})
