import * as React from 'react'
import { useRender } from '@base-ui/react/use-render'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('render로 최종 요소를 고르기', () => {
  it('요소를 넘기면 양쪽 속성을 합치고 요소 쪽 핸들러를 먼저 부른다', () => {
    const calls: string[] = []
    function View() {
      return useRender({
        defaultTagName: 'button',
        props: {
          id: 'internal',
          className: 'internal',
          style: { color: 'red', padding: 4 },
          onClick: () => calls.push('internal'),
        },
        render: (
          <a
            href="#target"
            id="external"
            className="external"
            style={{ color: 'blue' }}
            onClick={() => calls.push('external')}
          >
            이동
          </a>
        ),
      })
    }
    const view = render(<View />)
    const link = view.getByRole('link')

    fireEvent.click(link)

    expect(link.id).toBe('external')
    expect(link.className).toBe('external internal')
    expect(link.style.color).toBe('blue')
    expect(link.style.padding).toBe('4px')
    expect(calls).toEqual(['external', 'internal'])
  })

  it('요소의 ref와 매개변수 ref와 속성 ref가 같은 DOM을 받는다', () => {
    const elementRef = React.createRef<HTMLButtonElement>()
    const parameterRef = React.createRef<HTMLButtonElement>()
    const propsRef = React.createRef<HTMLButtonElement>()
    function View() {
      return useRender({
        ref: parameterRef,
        props: { ref: propsRef },
        render: <button ref={elementRef}>확인</button>,
      })
    }
    const view = render(<View />)
    const button = view.getByRole('button')

    expect(elementRef.current).toBe(button)
    expect(parameterRef.current).toBe(button)
    expect(propsRef.current).toBe(button)

    view.unmount()
    expect(elementRef.current).toBeNull()
    expect(parameterRef.current).toBeNull()
    expect(propsRef.current).toBeNull()
  })

  it('함수형 render는 상태를 받지만 반환 요소에 속성을 자동으로 붙이지 않는다', () => {
    const click = vi.fn()
    const callback = vi.fn((props: React.HTMLAttributes<HTMLElement>, state: { open: boolean }) => (
      <span>{`${String(state.open)}:${props.id}`}</span>
    ))
    function View() {
      return useRender({
        state: { open: true },
        props: { id: 'source', onClick: click },
        render: callback,
      })
    }
    const view = render(<View />)
    const span = view.getByText('true:source')

    fireEvent.click(span)

    expect(span.id).toBe('')
    expect(span.hasAttribute('data-open')).toBe(false)
    expect(click).not.toHaveBeenCalled()
    expect(callback.mock.calls[0][1]).toEqual({ open: true })
  })

  it('기본 button과 img에는 기본 속성을 주지만 명시한 값이 우선한다', () => {
    function View() {
      const button = useRender({ defaultTagName: 'button', props: { children: '기본' } })
      const submit = useRender({ defaultTagName: 'button', props: { type: 'submit', children: '전송' } })
      const image = useRender({ defaultTagName: 'img' })
      const namedImage = useRender({ defaultTagName: 'img', props: { alt: '설명' } })
      return <>{button}{submit}{image}{namedImage}</>
    }
    const view = render(<View />)

    expect(view.getByText('기본').getAttribute('type')).toBe('button')
    expect(view.getByText('전송').getAttribute('type')).toBe('submit')
    expect(Array.from(view.container.querySelectorAll('img'), (img) => img.getAttribute('alt'))).toEqual(['', '설명'])
  })

  it('대체 요소에는 기본 태그의 button type을 덧붙이지 않는다', () => {
    function View() {
      return useRender({ defaultTagName: 'button', render: <button>대체</button> })
    }
    const view = render(<View />)

    expect(view.getByRole('button').hasAttribute('type')).toBe(false)
  })

  it('비활성화한 render는 호출하지 않고 다시 활성화하면 같은 훅에서 렌더한다', () => {
    const callback = vi.fn((props: React.HTMLAttributes<HTMLElement>) => <div {...props}>표시</div>)
    function View({ enabled }: { enabled: boolean }) {
      return useRender({ enabled, render: callback })
    }
    const view = render(<View enabled={false} />)
    expect(view.container.childElementCount).toBe(0)
    expect(callback).not.toHaveBeenCalled()

    view.rerender(<View enabled />)

    expect(view.getByText('표시')).toBeTruthy()
    expect(callback).toHaveBeenCalledTimes(1)
  })

  it('대문자로 시작하는 함수형 render는 개발 경고를 내고 함수로 호출한다', () => {
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {})
    function RenderButton(props: React.HTMLAttributes<HTMLElement>) {
      return <button {...props}>확인</button>
    }
    function View() {
      return useRender({ render: RenderButton })
    }
    const view = render(<View />)

    expect(view.getByRole('button')).toBeTruthy()
    expect(warning).toHaveBeenCalled()
  })
})
