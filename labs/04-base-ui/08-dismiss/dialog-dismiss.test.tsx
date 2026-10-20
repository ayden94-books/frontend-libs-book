import { Dialog } from '@base-ui/react/dialog'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

afterEach(cleanup)

function Example({ blocked = false, onOpenChange }: {
  blocked?: boolean
  onOpenChange: Dialog.Root.Props['onOpenChange']
}) {
  return (
    <>
      <div data-testid="outside">바깥 영역</div>
      <Dialog.Root defaultOpen modal={false} disablePointerDismissal={blocked}
        onOpenChange={onOpenChange}>
        <Dialog.Portal>
          <Dialog.Popup>
            <Dialog.Title>설정</Dialog.Title>
            <Dialog.Description>닫기 이유를 확인합니다.</Dialog.Description>
            <button>내부 버튼</button>
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  )
}

describe('실제 Dialog의 닫기 판정', () => {
  it('Escape를 누르면 escape-key 이유로 Dialog가 닫힌다', async () => {
    const onOpenChange = vi.fn()
    render(<Example onOpenChange={onOpenChange} />)
    expect(screen.getByRole('dialog')).not.toBeNull()

    await act(async () => { fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' }) })

    expect(onOpenChange).toHaveBeenCalledWith(
      false, expect.objectContaining({ reason: 'escape-key' }),
    )
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('비모달 Dialog는 바깥에서 누르기 시작할 때가 아니라 click에서 닫힌다', async () => {
    const user = userEvent.setup()
    const onOpenChange = vi.fn()
    render(<Example onOpenChange={onOpenChange} />)
    const outside = screen.getByTestId('outside')

    await user.pointer({ target: outside, keys: '[MouseLeft>]' })

    expect(screen.getByRole('dialog')).not.toBeNull()
    expect(onOpenChange).not.toHaveBeenCalled()

    await user.pointer({ target: outside, keys: '[/MouseLeft]' })

    expect(onOpenChange).toHaveBeenCalledWith(
      false, expect.objectContaining({ reason: 'outside-press' }),
    )
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('disablePointerDismissal은 바깥 누르기를 막지만 Escape는 막지 않는다', async () => {
    const user = userEvent.setup()
    const onOpenChange = vi.fn()
    render(<Example blocked onOpenChange={onOpenChange} />)

    await user.click(screen.getByTestId('outside'))

    expect(screen.getByRole('dialog')).not.toBeNull()
    expect(onOpenChange).not.toHaveBeenCalled()

    await act(async () => { fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' }) })
    expect(onOpenChange).toHaveBeenCalledWith(
      false, expect.objectContaining({ reason: 'escape-key' }),
    )
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('중첩 Dialog에서 Escape를 한 번 누르면 안쪽만 닫힌다', async () => {
    const outerChange = vi.fn()
    const innerChange = vi.fn()
    render(
      <Dialog.Root defaultOpen onOpenChange={outerChange}>
        <Dialog.Portal>
          <Dialog.Popup>
            <Dialog.Title>바깥 대화상자</Dialog.Title>
            <Dialog.Description>부모입니다.</Dialog.Description>
            <Dialog.Root defaultOpen onOpenChange={innerChange}>
              <Dialog.Portal>
                <Dialog.Popup>
                  <Dialog.Title>안쪽 대화상자</Dialog.Title>
                  <Dialog.Description>자식입니다.</Dialog.Description>
                </Dialog.Popup>
              </Dialog.Portal>
            </Dialog.Root>
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>,
    )

    await act(async () => {
      fireEvent.keyDown(screen.getByRole('dialog', { name: '안쪽 대화상자' }), { key: 'Escape' })
    })

    expect(innerChange).toHaveBeenCalledWith(
      false, expect.objectContaining({ reason: 'escape-key' }),
    )
    expect(outerChange).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog', { name: '바깥 대화상자' })).not.toBeNull()
    expect(screen.queryByRole('dialog', { name: '안쪽 대화상자' })).toBeNull()
  })
})
