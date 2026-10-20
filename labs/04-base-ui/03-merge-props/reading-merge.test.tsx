import * as React from 'react'
import { mergeProps, mergePropsN } from '@base-ui/react/merge-props'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

afterEach(cleanup)

describe('mergeProps의 종류별 병합', () => {
  it('세 객체의 클릭 핸들러는 오른쪽부터 왼쪽으로 실행된다', () => {
    const calls: string[] = []
    const props = mergeProps<'button'>(
      { onClick: () => calls.push('first') },
      { onClick: () => calls.push('second') },
      { onClick: () => calls.push('third') },
    )
    const view = render(<button {...props}>실행</button>)

    fireEvent.click(view.getByRole('button'))

    expect(calls).toEqual(['third', 'second', 'first'])
  })

  it('preventBaseUIHandler는 앞선 핸들러만 막고 기본 동작을 취소하지 않는다', () => {
    const internal = vi.fn()
    const defaults: boolean[] = []
    const props = mergeProps<'button'>(
      { onClick: internal },
      {
        onClick(event) {
          event.preventBaseUIHandler()
          defaults.push(event.defaultPrevented)
        },
      },
    )
    const view = render(<button {...props}>실행</button>)

    fireEvent.click(view.getByRole('button'))

    expect(internal).not.toHaveBeenCalled()
    expect(defaults).toEqual([false])
  })

  it('preventDefault만 호출하면 앞선 핸들러도 실행된다', () => {
    const internal = vi.fn()
    const props = mergeProps<'button'>(
      { onClick: internal },
      { onClick: (event) => event.preventDefault() },
    )
    const view = render(<button {...props}>실행</button>)

    const notCanceled = fireEvent.click(view.getByRole('button'))

    expect(notCanceled).toBe(false)
    expect(internal).toHaveBeenCalledTimes(1)
  })

  it('객체 하나의 핸들러에도 preventBaseUIHandler가 준비된다', () => {
    const flags: boolean[] = []
    const props = mergeProps<'button'>(undefined, {
      onClick(event) {
        event.preventBaseUIHandler()
        flags.push(event.baseUIHandlerPrevented ?? false)
      },
    })
    const view = render(<button {...props}>실행</button>)

    fireEvent.click(view.getByRole('button'))

    expect(flags).toEqual([true])
  })

  it('일반 값을 받는 콜백은 두 핸들러를 모두 실행하고 오른쪽 반환값을 돌려준다', () => {
    const calls: string[] = []
    function Custom(_props: { onValueChange?: (value: number) => string }) {
      return null
    }
    const props = mergeProps<typeof Custom>(
      { onValueChange: (value) => { calls.push(`left:${value}`); return 'left' } },
      { onValueChange: (value) => { calls.push(`right:${value}`); return 'right' } },
    )

    const result = props.onValueChange?.(7)

    expect(calls).toEqual(['right:7', 'left:7'])
    expect(result).toBe('right')
  })

  it('클래스는 오른쪽이 앞에 오고 스타일은 오른쪽의 같은 키가 우선한다', () => {
    const first = { className: 'first repeated', style: { color: 'red', padding: 4 } }
    const second = { className: 'second repeated', style: { color: 'blue' } }

    const result = mergeProps<'div'>(first, second)

    expect(result.className).toBe('second repeated first repeated')
    expect(result.style).toEqual({ color: 'blue', padding: 4 })
    expect(first.style).toEqual({ color: 'red', padding: 4 })
  })

  it('undefined 핸들러는 기존 핸들러를 남기지만 일반 속성은 덮어쓴다', () => {
    const click = vi.fn()
    const props = mergeProps<'button'>(
      { title: 'old', onClick: click, className: 'old', style: { color: 'red' } },
      { title: undefined, onClick: undefined, className: '', style: undefined },
    )
    const view = render(<button {...props}>실행</button>)

    fireEvent.click(view.getByRole('button'))

    expect(click).toHaveBeenCalledTimes(1)
    expect(props.title).toBeUndefined()
    expect(props.className).toBe('old')
    expect(props.style).toEqual({ color: 'red' })
  })

  it('ref는 병합하지 않고 마지막 ref로 덮어쓴다', () => {
    const first = React.createRef<HTMLButtonElement>()
    const last = React.createRef<HTMLButtonElement>()
    const props = mergeProps<'button'>({ ref: first }, { ref: last })
    const view = render(<button {...props}>실행</button>)

    expect(first.current).toBeNull()
    expect(last.current).toBe(view.getByRole('button'))
  })

  it('getter는 앞선 병합 결과를 받고 반환 객체가 그 결과를 대체한다', () => {
    let received: string | undefined

    const props = mergeProps<'button'>(
      { title: 'first', className: 'first' },
      { className: 'second' },
      (previous) => {
        received = previous.className
        return { id: 'replacement' }
      },
    )

    expect(received).toBe('second first')
    expect(props).toEqual({ id: 'replacement' })
  })

  it('getter가 연결한 핸들러는 중단 플래그를 직접 확인해야 한다', () => {
    const calls: string[] = []
    const props = mergeProps<'button'>(
      {
        onClick(event) {
          calls.push('external')
          event.preventBaseUIHandler()
        },
      },
      (previous) => ({
        ...previous,
        onClick(event) {
          previous.onClick?.(event)
          if (event.baseUIHandlerPrevented) return
          calls.push('getter')
        },
      }),
    )
    const view = render(<button {...props}>실행</button>)

    fireEvent.click(view.getByRole('button'))

    expect(calls).toEqual(['external'])
  })

  it('소문자 on 이름은 핸들러로 합치지 않고 일반 값처럼 덮어쓴다', () => {
    const first = vi.fn()
    const last = vi.fn()
    function Custom(_props: { oncustom?: () => void }) {
      return null
    }
    const props = mergeProps<typeof Custom>({ oncustom: first }, { oncustom: last })

    props.oncustom?.()

    expect(first).not.toHaveBeenCalled()
    expect(last).toHaveBeenCalledTimes(1)
  })

  it('배열형 병합도 같은 클래스 순서와 일반 속성 우선순위를 따른다', () => {
    const props = mergePropsN<'div'>([
      { className: 'a', title: 'a' },
      undefined,
      { className: 'b', title: 'b' },
      { className: 'c' },
    ])

    expect(props.className).toBe('c b a')
    expect(props.title).toBe('b')
    expect(mergePropsN([])).toEqual({})
  })
})
