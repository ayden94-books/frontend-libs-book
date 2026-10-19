import { createSubject } from './createSubject'
import { getEventValue, getValueAs, readField, writeField } from './fieldValue'
import type { InputRef, ValueOptions } from './fieldValue'
import { get, set, unset } from './paths'
import type { MiniResolver } from './resolver'
import { clone, deepEqual, dirtyTree, lookupError } from './trees'
import { shouldValidate, validateField } from './validation'
import type { Mode, Rules } from './validation'

export type Values = Record<string, unknown>
export type FormState = {
  isDirty: boolean
  dirtyFields: Values
  touchedFields: Values
  errors: Values
  isValidating: boolean
  isSubmitting: boolean
  isSubmitted: boolean
  submitCount: number
}
export type FormEvent = { name?: string; values?: Values; state: Partial<FormState> }
export type FormOptions = {
  defaultValues?: Values
  mode?: Mode
  reValidateMode?: Mode
  criteriaMode?: 'firstError' | 'all'
  resolver?: MiniResolver
  shouldFocusError?: boolean
}
export type RegisterOptions = Rules & ValueOptions
type Field = { rules: RegisterOptions; refs: InputRef[]; focus?: () => void }
type SetOptions = { shouldDirty?: boolean; shouldTouch?: boolean; shouldValidate?: boolean }
type ResetOptions = { keepDefaultValues?: boolean; keepValues?: boolean }

function emptyState(): FormState {
  return {
    isDirty: false, dirtyFields: {}, touchedFields: {}, errors: {},
    isValidating: false, isSubmitting: false, isSubmitted: false, submitCount: 0,
  }
}

export function createMiniControl(options: FormOptions = {}) {
  let defaultValues = clone(options.defaultValues ?? {})
  let values = clone(defaultValues)
  let state = emptyState()
  let revision = 0
  let validationRun = 0
  const fields = new Map<string, Field>()
  const subject = createSubject<FormEvent>()
  const arrayIds = new Map<string, string[]>()
  let nextId = 0

  function publish(patch: Partial<FormState>, name?: string, withValues = false) {
    const changed: Partial<FormState> = {}
    for (const key of Object.keys(patch) as (keyof FormState)[]) {
      if (!deepEqual(state[key], patch[key])) {
        Object.assign(changed, { [key]: patch[key] })
      }
    }
    state = { ...state, ...patch }
    if (withValues || Object.keys(changed).length) {
      subject.next({ name, state: changed, ...(withValues ? { values: clone(values) } : {}) })
    }
  }

  function getValues(name?: string): unknown {
    return clone(name === undefined ? values : get(values, name))
  }

  function dirtyState() {
    return {
      isDirty: !deepEqual(defaultValues, values),
      dirtyFields: (dirtyTree(defaultValues, values) ?? {}) as Values,
    }
  }

  function syncRefs(name?: string) {
    for (const [fieldName, field] of fields) {
      if (!name || fieldName === name || fieldName.startsWith(name + '.')) {
        writeField(field.refs, get(values, fieldName))
      }
    }
  }

  function setValue(name: string, value: unknown, config: SetOptions = {}) {
    revision++
    const field = fields.get(name)
    set(values, name, clone(field ? getValueAs(value, field.rules) : value))
    syncRefs(name)
    const patch: Partial<FormState> = config.shouldDirty ? dirtyState() : {}
    if (config.shouldTouch) {
      const touchedFields = clone(state.touchedFields)
      set(touchedFields, name, true)
      patch.touchedFields = touchedFields
    }
    publish(patch, name, true)
    return config.shouldValidate ? trigger(name) : undefined
  }

  async function trigger(name?: string) {
    const run = ++validationRun
    const startedRevision = revision
    const snapshot = clone(values)
    publish({ isValidating: true }, name)
    try {
      let errors = name ? clone(state.errors) : {}
      let parsedValues = snapshot
      if (options.resolver) {
        const result = await options.resolver(snapshot)
        parsedValues = result.values
        if (name) {
          const previous = lookupError(errors, name)
          const next = lookupError(result.errors, name)
          unset(errors, previous.name)
          if (next.error) { set(errors, next.name, next.error) }
        } else {
          errors = result.errors
        }
      } else {
        for (const [fieldName, field] of fields) {
          if (name && name !== fieldName) { continue }
          const error = await validateField(get(snapshot, fieldName), field.rules, snapshot, options.criteriaMode)
          if (error) { set(errors, fieldName, error) } else { unset(errors, fieldName) }
        }
      }
      if (run !== validationRun || startedRevision !== revision) {
        return { valid: false, values: snapshot, stale: true }
      }
      publish({ errors }, name)
      return { valid: name ? !lookupError(errors, name).error : Object.keys(errors).length === 0, values: parsedValues, stale: false }
    } finally {
      if (run === validationRun) { publish({ isValidating: false }, name) }
    }
  }

  async function change(name: string, value: unknown, event: 'change' | 'blur') {
    const wasTouched = Boolean(get(state.touchedFields, name))
    if (event === 'change') {
      revision++
      set(values, name, clone(value))
      publish(dirtyState(), name, true)
    } else {
      const touchedFields = clone(state.touchedFields)
      set(touchedFields, name, true)
      publish({ touchedFields }, name)
    }
    if (shouldValidate(
      options.mode ?? 'onSubmit', event, wasTouched,
      state.isSubmitted, options.reValidateMode ?? 'onChange',
    )) {
      await trigger(name)
    }
  }

  function register(name: string, rules: RegisterOptions = {}) {
    const field = fields.get(name) ?? { rules, refs: [] }
    fields.set(name, field)
    field.rules = rules
    let attached: InputRef | null = null
    return {
      name,
      ref(ref: InputRef | null) {
        if (attached) { field.refs = field.refs.filter((item) => item !== attached) }
        attached = ref
        if (!ref) { return }
        if (!field.refs.includes(ref)) { field.refs.push(ref) }
        field.focus = () => ref.focus()
        if (get(values, name) === undefined) {
          set(values, name, readField(field.refs, rules, Array.isArray(get(defaultValues, name))))
        } else {
          writeField([ref], get(values, name))
        }
      },
      async onChange(event: unknown) {
        const value = field.refs.length
          ? readField(field.refs, field.rules, Array.isArray(get(defaultValues, name)))
          : getEventValue(event)
        await change(name, value, 'change')
      },
      onBlur: () => change(name, get(values, name), 'blur'),
    }
  }

  function setFocusRef(name: string, ref: { focus: () => void } | null) {
    const field = fields.get(name)
    if (field) { field.focus = ref ? () => ref.focus() : undefined }
  }

  function focusError() {
    for (const [name, field] of fields) {
      if (get(state.errors, name) && field.focus) { field.focus(); break }
    }
  }

  function handleSubmit(
    onValid: (submitted: Values) => unknown | Promise<unknown>,
    onInvalid?: (errors: Values) => unknown | Promise<unknown>,
  ) {
    return async (event?: { preventDefault(): void }) => {
      event?.preventDefault()
      publish({ isSubmitting: true })
      try {
        const result = await trigger()
        if (result.stale) { return }
        if (result.valid) {
          await onValid(clone(result.values))
        } else {
          await onInvalid?.(clone(state.errors))
          if (options.shouldFocusError !== false) { focusError() }
        }
      } finally {
        publish({ isSubmitting: false, isSubmitted: true, submitCount: state.submitCount + 1 })
      }
    }
  }

  function reset(nextValues?: Values, config: ResetOptions = {}) {
    revision++
    validationRun++
    const next = clone(nextValues ?? defaultValues)
    if (!config.keepDefaultValues) { defaultValues = clone(next) }
    if (!config.keepValues) { values = next; arrayIds.clear(); syncRefs() }
    publish({ ...emptyState(), ...dirtyState() }, undefined, true)
  }

  function resetField(name: string, config: { defaultValue?: unknown; keepTouched?: boolean; keepError?: boolean } = {}) {
    if (!fields.has(name)) { return }
    revision++
    if (config.defaultValue !== undefined) { set(defaultValues, name, clone(config.defaultValue)) }
    set(values, name, clone(get(defaultValues, name)))
    const touchedFields = clone(state.touchedFields)
    const errors = clone(state.errors)
    if (!config.keepTouched) { unset(touchedFields, name) }
    if (!config.keepError) { unset(errors, name) }
    syncRefs(name)
    publish({ ...dirtyState(), touchedFields, errors }, name, true)
  }

  function getArrayIds(name: string): string[] {
    const current = get(values, name)
    const length = Array.isArray(current) ? current.length : 0
    const ids = arrayIds.get(name) ?? []
    while (ids.length < length) { ids.push(`mini-${++nextId}`) }
    ids.length = length
    arrayIds.set(name, ids)
    return [...ids]
  }

  function replaceArray(name: string, next: Values[], origins: (number | undefined)[]) {
    const oldIds = getArrayIds(name)
    arrayIds.set(name, origins.map((index) => index === undefined ? `mini-${++nextId}` : oldIds[index]))
    revision++
    set(values, name, clone(next))
    const patch: Partial<FormState> = dirtyState()
    for (const key of ['errors', 'touchedFields'] as const) {
      const tree = clone(state[key])
      const old = get(tree, name)
      if (Array.isArray(old)) {
        const mapped = origins.map((index) => index === undefined ? undefined : old[index])
        const rootError: unknown = Reflect.get(old, 'root')
        if (rootError) { Reflect.set(mapped, 'root', rootError) }
        if (mapped.some(Boolean) || rootError) { set(tree, name, mapped) } else { unset(tree, name) }
      }
      patch[key] = tree
    }
    for (const fieldName of fields.keys()) {
      if (fieldName.startsWith(name + '.')) { fields.delete(fieldName) }
    }
    for (const arrayName of arrayIds.keys()) {
      if (arrayName.startsWith(name + '.')) { arrayIds.delete(arrayName) }
    }
    publish(patch, name, true)
  }

  return {
    register, setValue, getValues, trigger, handleSubmit, reset, resetField,
    change, setFocusRef, getArrayIds, replaceArray,
    getState: () => state,
    getDefaultValues: () => clone(defaultValues),
    subscribe: subject.subscribe,
  }
}

export type MiniControl = ReturnType<typeof createMiniControl>
