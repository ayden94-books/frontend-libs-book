import { Dialog } from '@base-ui/react/dialog'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

afterEach(cleanup)

function Content() {
  return (
    <Dialog.Portal>
      <Dialog.Popup>
        <Dialog.Title>설정</Dialog.Title>
        <Dialog.Description>설정을 변경합니다.</Dialog.Description>
        <Dialog.Close>닫기</Dialog.Close>
      </Dialog.Popup>
    </Dialog.Portal>
  )
}

describe('실제 Dialog의 상태 변경', () => {
  it('onOpenChange에서 cancel을 호출하면 트리거를 눌러도 닫힌 상태를 유지한다', async () => {
    const cancellations: boolean[] = []
    const onOpenChange = vi.fn((_open: boolean, details: Dialog.Root.ChangeEventDetails) => {
      cancellations.push(details.isCanceled)
      details.cancel()
      cancellations.push(details.isCanceled)
    })
    render(
      <Dialog.Root onOpenChange={onOpenChange}>
        <Dialog.Trigger>열기</Dialog.Trigger>
        <Content />
      </Dialog.Root>,
    )
    const trigger = screen.getByRole('button', { name: '열기' })
    expect(screen.queryByRole('dialog')).toBeNull()

    await act(async () => { fireEvent.click(trigger) })

    expect(onOpenChange).toHaveBeenCalledTimes(1)
    expect(onOpenChange.mock.calls[0][0]).toBe(true)
    expect(cancellations).toEqual([false, true])
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
  })

  it('제어된 Dialog는 닫기를 요청해도 부모가 open을 바꿀 때까지 열린다', async () => {
    const onOpenChange = vi.fn()
    const view = render(
      <Dialog.Root open onOpenChange={onOpenChange}>
        <Dialog.Trigger>열기</Dialog.Trigger>
        <Content />
      </Dialog.Root>,
    )
    const popup = screen.getByRole('dialog')

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '닫기' })) })

    expect(onOpenChange).toHaveBeenCalledWith(
      false, expect.objectContaining({ reason: 'close-press' }),
    )
    expect(screen.getByRole('dialog')).toBe(popup)
    expect(popup.hasAttribute('data-open')).toBe(true)

    view.rerender(
      <Dialog.Root open={false} onOpenChange={onOpenChange}>
        <Dialog.Trigger>열기</Dialog.Trigger>
        <Content />
      </Dialog.Root>,
    )
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('루트 밖 트리거는 루트가 붙기 전에는 닫혀 있고 붙은 뒤 같은 핸들로 연다', async () => {
    const handle = Dialog.createHandle<string>()
    function Example({ attached }: { attached: boolean }) {
      return (
        <>
          <Dialog.Trigger handle={handle} id="external" payload="문서">바깥 열기</Dialog.Trigger>
          {attached && (
            <Dialog.Root handle={handle}>
              {({ payload }) => <><output>{payload}</output><Content /></>}
            </Dialog.Root>
          )}
        </>
      )
    }
    const view = render(<Example attached={false} />)
    const trigger = screen.getByRole('button', { name: '바깥 열기' })

    await act(async () => { fireEvent.click(trigger) })
    expect(handle.isOpen).toBe(false)
    expect(trigger.getAttribute('aria-expanded')).toBe('false')

    view.rerender(<Example attached />)
    await act(async () => { fireEvent.click(trigger) })

    expect(handle.isOpen).toBe(true)
    expect(screen.getByRole('dialog').id).toBe(trigger.getAttribute('aria-controls'))
    expect(screen.getByText('문서').textContent).toBe('문서')

    view.rerender(<Example attached={false} />)
    expect(handle.isOpen).toBe(false)
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
  })

  it('트리거 없이 여는 핸들은 하나뿐인 트리거의 payload를 가져오지 않는다', async () => {
    const handle = Dialog.createHandle<string>()
    render(
      <>
        <Dialog.Trigger handle={handle} id="only" payload="트리거 값">하나뿐인 버튼</Dialog.Trigger>
        <Dialog.Root handle={handle}>
          {({ payload }) => <><output>{payload}</output><Content /></>}
        </Dialog.Root>
      </>,
    )

    await act(async () => { handle.openWithPayload('핸들 값') })

    expect(screen.getByText('핸들 값').textContent).toBe('핸들 값')
    expect(screen.getByRole('button', { name: '하나뿐인 버튼', hidden: true })
      .getAttribute('aria-expanded')).toBe('false')
    expect(handle.isOpen).toBe(true)
  })
})
