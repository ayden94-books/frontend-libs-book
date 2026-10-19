export type InputRef = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
export type ValueOptions = {
  valueAsNumber?: boolean
  valueAsDate?: boolean
  setValueAs?: (value: unknown) => unknown
}

export function getValueAs(value: unknown, options: ValueOptions) {
  if (value === undefined) { return value }
  if (options.valueAsNumber) {
    return value === '' ? NaN : value ? Number(value) : value
  }
  if (options.valueAsDate && typeof value === 'string') { return new Date(value) }
  return options.setValueAs ? options.setValueAs(value) : value
}

export function getEventValue(event: unknown): unknown {
  if (event && typeof event === 'object' && 'target' in event) {
    const target = event.target
    if (target && typeof target === 'object') {
      if ('type' in target && target.type === 'checkbox' && 'checked' in target) {
        return target.checked
      }
      if ('type' in target && target.type === 'file' && 'files' in target) {
        return target.files
      }
      if ('value' in target) { return target.value }
    }
  }
  return event
}

export function readField(refs: InputRef[], options: ValueOptions, arrayDefault: boolean) {
  const first = refs[0]
  if (first instanceof HTMLInputElement && first.type === 'file') { return first.files }
  if (first instanceof HTMLInputElement && first.type === 'radio') {
    return refs.find((ref) => ref instanceof HTMLInputElement && ref.checked && !ref.disabled)?.value ?? null
  }
  if (first instanceof HTMLInputElement && first.type === 'checkbox') {
    const checked = refs.filter((ref) => ref instanceof HTMLInputElement && ref.checked && !ref.disabled)
    if (refs.length > 1 || arrayDefault) { return checked.map((ref) => ref.value) }
    if (!checked.length) { return false }
    return first.hasAttribute('value') && first.value !== '' ? first.value : true
  }
  if (first instanceof HTMLSelectElement && first.multiple) {
    return [...first.selectedOptions].map((option) => option.value)
  }
  return getValueAs(first?.value, options)
}

export function writeField(refs: InputRef[], value: unknown) {
  for (const ref of refs) {
    if (ref instanceof HTMLInputElement && ref.type === 'file') {
      ref.value = ''
    } else if (ref instanceof HTMLInputElement && ref.type === 'radio') {
      ref.checked = ref.value === value
    } else if (ref instanceof HTMLInputElement && ref.type === 'checkbox') {
      ref.checked = Array.isArray(value) ? value.includes(ref.value) : Boolean(value)
    } else if (ref instanceof HTMLSelectElement && ref.multiple) {
      for (const option of ref.options) {
        option.selected = Array.isArray(value) && value.includes(option.value)
      }
    } else {
      ref.value = value == null ? '' : String(value)
    }
  }
}
