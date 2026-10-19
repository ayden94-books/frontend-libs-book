import { useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react'
import { createMiniControl } from './createMiniControl'
import type { FormOptions, FormState, MiniControl, RegisterOptions, Values } from './createMiniControl'
import { getEventValue } from './fieldValue'
import { get } from './paths'
import { deepEqual, lookupError } from './trees'

export function matchesName(name?: string, changed?: string, exact = false) {
  if (!name || !changed || name === changed) { return true }
  return exact
    ? name.startsWith(changed + '.')
    : name.startsWith(changed) || changed.startsWith(name)
}

export function useMiniFormState(control: MiniControl) {
  const readKeys = useRef(new Set<keyof FormState>())
  const [, render] = useReducer((count: number) => count + 1, 0)
  useLayoutEffect(() => control.subscribe((event) => {
    if ((Object.keys(event.state) as (keyof FormState)[]).some((key) => readKeys.current.has(key))) {
      render()
    }
  }), [control])
  return useMemo(() => {
    const result = {} as FormState
    for (const key of Object.keys(control.getState()) as (keyof FormState)[]) {
      Object.defineProperty(result, key, {
        get() { readKeys.current.add(key); return control.getState()[key] },
      })
    }
    return result
  }, [control])
}

export function useMiniForm(options: FormOptions = {}) {
  const controlRef = useRef<MiniControl | null>(null)
  if (controlRef.current === null) { controlRef.current = createMiniControl(options) }
  const control = controlRef.current
  const formState = useMiniFormState(control)
  const watched = useRef(new Set<string | undefined>())
  const [, render] = useReducer((count: number) => count + 1, 0)
  useLayoutEffect(() => control.subscribe((event) => {
    if (event.values && [...watched.current].some((name) =>
      name === undefined || !event.name || name === event.name || event.name.startsWith(name + '.'),
    )) {
      render()
    }
  }), [control])
  return {
    ...control, control, formState,
    watch(name?: string) { watched.current.add(name); return control.getValues(name) },
  }
}

export function useMiniWatch(control: MiniControl, name?: string, exact = false) {
  const [snapshot, setSnapshot] = useState(() => ({ control, name, value: control.getValues(name) }))
  const latest = useRef(snapshot)
  latest.current = snapshot
  const value = snapshot.control === control && snapshot.name === name
    ? snapshot.value : control.getValues(name)
  useLayoutEffect(() => {
    const update = () => {
      const next = control.getValues(name)
      const previous = latest.current
      if (previous.control !== control || previous.name !== name || !deepEqual(previous.value, next)) {
        latest.current = { control, name, value: next }
        setSnapshot(latest.current)
      }
    }
    const unsubscribe = control.subscribe((event) => {
      if (event.values && matchesName(name, event.name, exact)) { update() }
    })
    update()
    return unsubscribe
  }, [control, name, exact])
  return value
}

export function useMiniController(control: MiniControl, name: string, rules: RegisterOptions = {}) {
  control.register(name, rules)
  const value = useMiniWatch(control, name, true)
  const state = useMiniFormState(control)
  return {
    field: {
      name, value,
      onChange: (event: unknown) => control.change(name, getEventValue(event), 'change'),
      onBlur: () => control.change(name, control.getValues(name), 'blur'),
      ref: (ref: { focus(): void } | null) => control.setFocusRef(name, ref),
    },
    fieldState: {
      error: lookupError(state.errors, name).error,
      isDirty: Boolean(get(state.dirtyFields, name)),
      isTouched: Boolean(get(state.touchedFields, name)),
    },
  }
}

export function useMiniFieldArray(control: MiniControl, name: string) {
  const [, render] = useReducer((count: number) => count + 1, 0)
  useLayoutEffect(() => control.subscribe((event) => {
    if (event.values && matchesName(name, event.name)) { render() }
  }), [control, name])
  const current = control.getValues(name)
  const rows = (Array.isArray(current) ? current : []) as Values[]
  const ids = control.getArrayIds(name)

  function edit(mutator: (entries: { row: Values; origin?: number }[]) => void) {
    const latest = control.getValues(name)
    const entries = (Array.isArray(latest) ? latest : []).map((row: Values, origin: number) => ({ row, origin } as { row: Values; origin?: number }))
    mutator(entries)
    control.replaceArray(name, entries.map(({ row }) => row), entries.map(({ origin }) => origin))
  }

  return {
    fields: rows.map((row, index) => ({ ...row, id: ids[index] })),
    append: (row: Values) => edit((entries) => { entries.push({ row }) }),
    insert: (index: number, row: Values) => edit((entries) => { entries.splice(index, 0, { row }) }),
    remove: (index: number) => edit((entries) => { entries.splice(index, 1) }),
    move: (from: number, to: number) => edit((entries) => { entries.splice(to, 0, entries.splice(from, 1)[0]) }),
    swap: (a: number, b: number) => edit((entries) => { [entries[a], entries[b]] = [entries[b], entries[a]] }),
    update: (index: number, row: Values) => edit((entries) => { entries[index] = { row } }),
  }
}
