import { act, cleanup, render, screen } from '@testing-library/react'
import { renderToString } from 'react-dom/server'
import { afterEach, describe, expect, it } from 'vitest'
import { create as realCreate } from 'zustand'
import { createStore } from '../02-vanilla/createStore'
import { create, useStore } from './useStore'

afterEach(cleanup)

const factories: Array<[string, typeof create]> = [['learning', create], ['zustand', realCreate]]

describe.each(factories)(
  '%s React binding', (_label, makeStore) => {
    it('bound store: external API update -> only the selected consumer renders', () => {
      const useCounter = makeStore<{ count: number; text: string }>()(
        () => ({ count: 0, text: 'fixed' }),
      )
      let countRenders = 0
      let textRenders = 0
      function Count() {
        const count = useCounter((state) => state.count)
        countRenders += 1
        return <output>count:{count}</output>
      }
      function Text() {
        const text = useCounter((state) => state.text)
        textRenders += 1
        return <output>{text}</output>
      }
      render(<><Count /><Text /></>)

      act(() => useCounter.setState({ count: 1 }))

      expect(screen.getByText('count:1')).toBeDefined()
      expect([countRenders, textRenders]).toEqual([2, 1])
    })

    it('server snapshot: current state differs -> render uses initial state', () => {
      const useCounter = makeStore(() => ({ count: 0 }))
      useCounter.setState({ count: 7 })
      function Count() {
        return <span>{useCounter((state) => state.count)}</span>
      }

      const html = renderToString(<Count />)

      expect(html).toBe('<span>0</span>')
      expect(useCounter.getState().count).toBe(7)
    })

    it('bound store: selector omitted -> hook returns the full state', () => {
      const useCounter = makeStore(() => ({ count: 3 }))
      function Count() {
        return <span>{useCounter().count}</span>
      }

      render(<Count />)

      expect(screen.getByText('3')).toBeDefined()
      expect(typeof useCounter.subscribe).toBe('function')
    })
  },
)

it('useStore: selector prop changes -> same store yields the newly selected field', () => {
  const store = createStore(() => ({ first: 'Ada', second: 'Lin' }))
  function Name({ field }: { field: 'first' | 'second' }) {
    return <span>{useStore(store, (state) => state[field])}</span>
  }
  const view = render(<Name field="first" />)

  view.rerender(<Name field="second" />)

  expect(screen.getByText('Lin')).toBeDefined()
})

it('useStore: component unmounts -> subscription cleanup runs', () => {
  const store = createStore(() => ({ count: 0 }))
  const subscribe = store.subscribe
  let active = 0
  store.subscribe = (listener) => {
    active += 1
    const unsubscribe = subscribe(listener)
    return () => { active -= 1; unsubscribe() }
  }
  function Count() {
    return <span>{useStore(store, (state) => state.count)}</span>
  }
  const view = render(<Count />)
  expect(active).toBe(1)

  view.unmount()

  expect(active).toBe(0)
})
