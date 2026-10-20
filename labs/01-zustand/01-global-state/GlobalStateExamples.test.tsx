import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import {
  ContextExample, getModuleCount, ModuleCounter, PropsCounter, resetModuleCount,
} from './GlobalStateExamples'

afterEach(() => {
  cleanup()
  resetModuleCount()
})

it('props로 받은 버튼을 누르면 소유자의 새 상태가 다시 전달된다', () => {
  render(<PropsCounter />)

  fireEvent.click(screen.getByRole('button'))

  expect(screen.getByRole('button').textContent).toBe('count:1')
})

it('Context 값의 count를 바꾸면 theme만 읽는 소비자도 다시 렌더된다', () => {
  const record = vi.fn()
  render(<ContextExample record={record} />)
  expect(record.mock.calls).toEqual([['count'], ['theme']])
  record.mockClear()

  fireEvent.click(screen.getByRole('button'))

  expect(record.mock.calls).toEqual([['count'], ['theme']])
  expect(screen.getByText('theme:light')).toBeDefined()
})

it('모듈 변수만 바꾸고 알리지 않으면 값은 바뀌어도 DOM은 그대로다', () => {
  const record = vi.fn()
  render(<ModuleCounter record={record} />)

  fireEvent.click(screen.getByRole('button'))

  expect(getModuleCount()).toBe(1)
  expect(screen.getByRole('button').textContent).toBe('module:0')
  expect(record).toHaveBeenCalledTimes(1)
})
