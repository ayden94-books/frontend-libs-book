export type FieldError = { type: string; message?: string; types?: Record<string, string | boolean | string[]> }
type Rule<T> = T | { value: T; message: string }
type ValidateResult = boolean | string | string[] | undefined
type Validator = (value: unknown, values: Record<string, unknown>) => ValidateResult | Promise<ValidateResult>
export type Rules = {
  required?: boolean | string | { value: boolean; message: string }
  min?: Rule<number | string>
  max?: Rule<number | string>
  minLength?: Rule<number>
  maxLength?: Rule<number>
  pattern?: Rule<RegExp>
  validate?: Validator | Record<string, Validator>
}
export type Mode = 'onSubmit' | 'onBlur' | 'onChange' | 'onTouched' | 'all'

function normalize<T>(rule: Rule<T> | undefined): { value: T | undefined; message: string } {
  return rule && typeof rule === 'object' && 'value' in rule
    ? rule : { value: rule as T | undefined, message: '' }
}

export async function validateField(
  value: unknown, rules: Rules, values: Record<string, unknown>,
  criteriaMode: 'firstError' | 'all' = 'firstError',
): Promise<FieldError | undefined> {
  let error: FieldError | undefined
  function fail(type: string, message = '') {
    error ??= { type, message }
    if (criteriaMode === 'all') {
      error.types = { ...error.types, [type]: message || true }
    }
    return criteriaMode !== 'all'
  }
  const empty = value == null || value === '' || (Array.isArray(value) && value.length === 0)
  const required = typeof rules.required === 'string'
    ? { value: Boolean(rules.required), message: rules.required }
    : normalize(rules.required)
  if (required.value && (empty || value === false)) {
    if (fail('required', required.message)) { return error }
  }
  if (!empty) {
    for (const key of ['max', 'min'] as const) {
      const rule = normalize(rules[key])
      if (rule.value === undefined) { continue }
      const numeric = !(value instanceof Date) && !Number.isNaN(Number(value))
      const actual = numeric ? Number(value) : new Date(value as string | Date).getTime()
      const boundary = numeric ? Number(rule.value) : new Date(rule.value).getTime()
      if (key === 'max' ? actual > boundary : actual < boundary) {
        if (fail(key, rule.message)) { return error }
        break
      }
    }
    if (typeof value === 'string' || Array.isArray(value)) {
      for (const key of ['maxLength', 'minLength'] as const) {
        const rule = normalize(rules[key])
        if (rule.value === undefined) { continue }
        if (key === 'maxLength' ? value.length > rule.value : value.length < rule.value) {
          if (fail(key, rule.message)) { return error }
          break
        }
      }
    }
    const pattern = normalize(rules.pattern)
    if (typeof value === 'string' && pattern.value && !value.match(pattern.value)) {
      if (fail('pattern', pattern.message)) { return error }
    }
  }
  const validators = typeof rules.validate === 'function' ? { validate: rules.validate } : rules.validate
  for (const [name, validator] of Object.entries(validators ?? {})) {
    const result = await validator(value, values)
    if (result === false || typeof result === 'string' || (Array.isArray(result) && result.every((item) => typeof item === 'string'))) {
      if (fail(name, typeof result === 'string' ? result : '')) { return error }
    }
  }
  return error
}

export function shouldValidate(
  mode: Mode, event: 'change' | 'blur', isTouched: boolean,
  isSubmitted: boolean, reValidateMode: Mode,
) {
  if (mode === 'all') { return true }
  if (!isSubmitted && mode === 'onTouched') { return isTouched || event === 'blur' }
  const active = isSubmitted ? reValidateMode : mode
  return active === 'onBlur' ? event === 'blur' : active === 'onChange' && event === 'change'
}
