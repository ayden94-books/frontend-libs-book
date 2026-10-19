import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import {
  ContextExample, getModuleCount, ModuleCounter, PropsCounter, resetModuleCount,
} from './GlobalStateExamples'

afterEach(() => {
  cleanup()
  resetModuleCount()
})

it('props counter: leaf click -> owner state reaches the leaf again', () => {
  render(<PropsCounter />)

  fireEvent.click(screen.getByRole('button'))

  expect(screen.getByRole('button').textContent).toBe('count:1')
})

it('Context: count changes -> both memoized consumers render again', () => {
  const record = vi.fn()
  render(<ContextExample record={record} />)
  expect(record.mock.calls).toEqual([['count'], ['theme']])
  record.mockClear()

  fireEvent.click(screen.getByRole('button'))

  expect(record.mock.calls).toEqual([['count'], ['theme']])
  expect(screen.getByText('theme:light')).toBeDefined()
})

it('module counter: mutation without notification -> DOM and render count stay unchanged', () => {
  const record = vi.fn()
  render(<ModuleCounter record={record} />)

  fireEvent.click(screen.getByRole('button'))

  expect(getModuleCount()).toBe(1)
  expect(screen.getByRole('button').textContent).toBe('module:0')
  expect(record).toHaveBeenCalledTimes(1)
})
