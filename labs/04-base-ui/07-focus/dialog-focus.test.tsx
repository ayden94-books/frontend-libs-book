import { Dialog } from '@base-ui/react/dialog'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

function Example({ modal = true }: { modal?: boolean | 'trap-focus' }) {
  return (
    <Dialog.Root modal={modal}>
      <Dialog.Trigger>열기</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Popup>
          <Dialog.Title>설정</Dialog.Title>
          <Dialog.Description>포커스를 확인합니다.</Dialog.Description>
          <input aria-label="이름" />
          <Dialog.Close>닫기</Dialog.Close>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

describe('실제 Dialog의 포커스', () => {
  it.each([true, 'trap-focus', false] as const)(
    'modal이 %s인 Dialog를 열면 입력에 포커스하고 닫으면 트리거로 돌아온다',
    async (modal) => {
      render(<Example modal={modal} />)
      const trigger = screen.getByRole('button', { name: '열기' })
      trigger.focus()
      expect(document.activeElement).toBe(trigger)

      await act(async () => { fireEvent.click(trigger) })
      await act(async () => { vi.advanceTimersToNextFrame() })

      expect(document.activeElement).toBe(screen.getByRole('textbox', { name: '이름' }))

      await act(async () => { fireEvent.click(screen.getByRole('button', { name: '닫기' })) })

      expect(document.activeElement).toBe(trigger)
    },
  )

  it('initialFocus가 false이면 열 때 트리거에서 포커스를 옮기지 않는다', async () => {
    render(
      <Dialog.Root modal={false}>
        <Dialog.Trigger>열기</Dialog.Trigger>
        <Dialog.Portal>
          <Dialog.Popup initialFocus={false}>
            <Dialog.Title>설정</Dialog.Title>
            <Dialog.Description>자동 포커스를 생략합니다.</Dialog.Description>
            <input aria-label="이름" />
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>,
    )
    const trigger = screen.getByRole('button', { name: '열기' })
    trigger.focus()

    await act(async () => { fireEvent.click(trigger) })
    await act(async () => { vi.advanceTimersToNextFrame() })

    expect(screen.getByRole('dialog')).not.toBeNull()
    expect(document.activeElement).toBe(trigger)
  })
})
