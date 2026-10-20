import { createFormControl, get, set } from 'react-hook-form'
import { expect, it, vi } from 'vitest'

it('점 경로로 값을 쓰면 객체와 배열이 만들어집니다', () => {
  const form = createFormControl<{ users: { name: string }[] }>()
  const stop = form.subscribe({ formState: { values: true }, callback: vi.fn() })

  form.setValue('users.0.name', 'Ada')

  expect(form.getValues()).toEqual({ users: [{ name: 'Ada' }] })
  stop()
})

it('설치 패키지의 경로 읽기는 null을 보존하고 없는 경로만 기본값으로 바꿉니다', () => {
  const values = { user: { name: null }, 'flat.name': 'Ada', count: 0 }

  expect(get(values, 'user.name', 'fallback')).toBeNull()
  expect(get(values, 'user.name.first', 'fallback')).toBe('fallback')
  expect(get(values, 'flat.name')).toBe('Ada')
  expect(get(values, 'count', 7)).toBe(0)
})

it('대괄호를 포함한 쓰기도 배열 경로로 해석합니다', () => {
  const values = {}

  set(values, 'users[1].name', 'Grace')

  expect(get(values, 'users.1.name')).toBe('Grace')
  expect(get(values, 'users')).toHaveLength(2)
})

it('금지된 프로토타입 경로는 읽거나 쓰지 않습니다', () => {
  const values = {}

  set(values, '__proto__.rhfBookMarker', 'changed')

  expect(get(values, '__proto__.toString', 'blocked')).toBe('blocked')
  expect(Object.hasOwn(Object.prototype, 'rhfBookMarker')).toBe(false)
})

it('이웃 오류는 남기고 마지막 오류를 지우면 빈 부모도 정리합니다', () => {
  const form = createFormControl<{ user: { name: string; city: string } }>()
  form.setError('user.name', { type: 'server' })
  form.setError('user.city', { type: 'server' })

  form.clearErrors('user.name')
  expect(form.getFieldState('user.city').invalid).toBe(true)
  form.clearErrors('user.city')

  expect(form.getErrors()).toEqual({})
})
