import { Dialog } from '@base-ui/react/dialog'
import { useRender } from '@base-ui/react/use-render'
import { getStateAttributesProps } from '@base-ui/react/internals/getStateAttributesProps'
import { useControlled } from '@base-ui/utils/useControlled'
import { act, cleanup, render, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('상태를 DOM 표현으로 옮기기', () => {
  it('true는 빈 속성이 되고 falsy 값은 생략되며 이름은 소문자가 된다', () => {
    const props = getStateAttributesProps({
      open: true,
      disabled: false,
      count: 0,
      empty: '',
      missing: undefined,
      nullable: null,
      invalid: NaN,
      isActive: true,
      side: 'top',
      index: 2,
    })

    expect(props).toEqual({
      'data-open': '',
      'data-isactive': '',
      'data-side': 'top',
      'data-index': '2',
    })
  })

  it('사용자 매핑은 false도 처리하고 null을 반환하면 기본 속성도 만들지 않는다', () => {
    function View() {
      return useRender({
        state: { open: false, internal: true, count: 0 },
        stateAttributesMapping: {
          open: (value) => ({ 'data-state': value ? 'open' : 'closed' }),
          internal: () => null,
          count: (value) => ({ 'data-count': String(value) }),
        },
      })
    }
    const view = render(<View />)
    const element = view.container.firstElementChild

    expect(element?.getAttribute('data-state')).toBe('closed')
    expect(element?.getAttribute('data-count')).toBe('0')
    expect(element?.hasAttribute('data-open')).toBe(false)
    expect(element?.hasAttribute('data-internal')).toBe(false)
  })

  it('명시한 요소 속성은 상태에서 만든 같은 이름의 속성을 덮어쓴다', () => {
    function View() {
      return useRender({
        state: { open: true },
        props: { 'data-open': 'custom' },
      })
    }
    const view = render(<View />)

    expect(view.container.firstElementChild?.getAttribute('data-open')).toBe('custom')
  })

  it('className과 style 함수는 같은 disabled 상태를 받아 표현을 바꾼다', () => {
    function View({ disabled }: { disabled: boolean }) {
      return (
        <Dialog.Root>
          <Dialog.Close
            disabled={disabled}
            className={(state) => state.disabled ? 'muted' : 'ready'}
            style={(state) => ({ opacity: state.disabled ? 0.4 : 1 })}
          >
            닫기
          </Dialog.Close>
        </Dialog.Root>
      )
    }
    const view = render(<View disabled />)
    const button = view.getByRole('button')
    expect(button.className).toBe('muted')
    expect(button.style.opacity).toBe('0.4')
    expect(button.hasAttribute('data-disabled')).toBe(true)

    view.rerender(<View disabled={false} />)

    expect(button.className).toBe('ready')
    expect(button.style.opacity).toBe('1')
    expect(button.hasAttribute('data-disabled')).toBe(false)
  })
})

describe('useControlled의 초기 모드와 기본값', () => {
  it('비제어 값은 setter로 바뀌고 나중의 controlled 값은 모드를 바꾸지 못한다', () => {
    const warning = vi.spyOn(console, 'error').mockImplementation(() => {})
    const initialProps: { controlled: number | undefined } = { controlled: undefined }
    const { result, rerender } = renderHook(
      ({ controlled }: { controlled: number | undefined }) =>
        useControlled({ controlled, default: 1, name: 'UncontrolledReading' }),
      { initialProps },
    )
    const setter = result.current[1]
    act(() => setter(2))
    expect(result.current[0]).toBe(2)

    rerender({ controlled: 9 })

    expect(result.current[0]).toBe(2)
    expect(result.current[1]).toBe(setter)
    expect(warning).toHaveBeenCalled()
  })

  it('제어 모드의 setter는 값을 바꾸지 않고 새 prop을 읽는다', () => {
    const { result, rerender } = renderHook(
      ({ controlled }) => useControlled({ controlled, default: 1, name: 'ControlledReading' }),
      { initialProps: { controlled: 4 } },
    )

    act(() => result.current[1](8))
    expect(result.current[0]).toBe(4)
    rerender({ controlled: 6 })

    expect(result.current[0]).toBe(6)
  })

  it('제어 값이 사라지면 최초 기본값으로 돌아가지만 setter는 계속 무시한다', () => {
    const warning = vi.spyOn(console, 'error').mockImplementation(() => {})
    const initialProps: { controlled: number | undefined; defaultValue: number } = {
      controlled: 8,
      defaultValue: 3,
    }
    const { result, rerender } = renderHook(
      ({ controlled, defaultValue }: { controlled: number | undefined; defaultValue: number }) =>
        useControlled({ controlled, default: defaultValue, name: 'MissingControlledReading' }),
      { initialProps },
    )

    rerender({ controlled: undefined, defaultValue: 10 })
    expect(result.current[0]).toBe(3)
    act(() => result.current[1](12))

    expect(result.current[0]).toBe(3)
    expect(warning).toHaveBeenCalled()
  })

  it('함수 기본값은 초기화 함수로 실행하지 않고 값으로 보관한다', () => {
    const initial = vi.fn(() => 'initial')
    const next = vi.fn(() => 'next')
    const { result } = renderHook(() =>
      useControlled({ controlled: undefined, default: initial, name: 'FunctionReading' }),
    )

    expect(result.current[0]).toBe(initial)
    expect(initial).not.toHaveBeenCalled()
    act(() => result.current[1](() => next))

    expect(result.current[0]).toBe(next)
    expect(next).not.toHaveBeenCalled()
  })

  it('null은 undefined와 달리 제어 값으로 취급한다', () => {
    const { result } = renderHook(() =>
      useControlled<string | null>({ controlled: null, default: 'fallback', name: 'NullReading' }),
    )

    act(() => result.current[1]('changed'))

    expect(result.current[0]).toBeNull()
  })

  it('비제어 기본값을 바꾸면 경고하지만 현재 값은 바꾸지 않는다', () => {
    const warning = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { result, rerender } = renderHook(
      ({ defaultValue }) =>
        useControlled({ controlled: undefined, default: defaultValue, name: 'ChangedDefaultReading' }),
      { initialProps: { defaultValue: 1 } },
    )

    rerender({ defaultValue: 2 })

    expect(result.current[0]).toBe(1)
    expect(warning).toHaveBeenCalled()
  })

  it('내용이 같은 새 기본값 객체는 개발 경고를 만들지 않는다', () => {
    const warning = vi.spyOn(console, 'error').mockImplementation(() => {})
    const initial = { count: 1 }
    const { result, rerender } = renderHook(
      ({ defaultValue }) =>
        useControlled({ controlled: undefined, default: defaultValue, name: 'EqualDefaultReading' }),
      { initialProps: { defaultValue: initial } },
    )

    rerender({ defaultValue: { count: 1 } })

    expect(result.current[0]).toBe(initial)
    expect(warning).not.toHaveBeenCalled()
  })

  it('순환 참조와 bigint가 있는 기본값도 경고 비교 때문에 렌더가 실패하지 않는다', () => {
    type Value = { count: bigint; self?: Value }
    const first: Value = { count: 1n }
    first.self = first
    const second: Value = { count: 1n }
    second.self = second
    const warning = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { result, rerender } = renderHook(
      ({ defaultValue }) =>
        useControlled({ controlled: undefined, default: defaultValue, name: 'CyclicDefaultReading' }),
      { initialProps: { defaultValue: first } },
    )

    rerender({ defaultValue: second })

    expect(result.current[0]).toBe(first)
    expect(warning).not.toHaveBeenCalled()
  })
})
