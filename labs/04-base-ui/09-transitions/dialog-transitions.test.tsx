import { Dialog } from '@base-ui/react/dialog'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

function Content({ popupRef }: { popupRef?: (element: HTMLDivElement | null) => void }) {
  return (
    <Dialog.Portal>
      <Dialog.Popup ref={popupRef}>
        <Dialog.Title>설정</Dialog.Title>
        <Dialog.Description>종료 시점을 확인합니다.</Dialog.Description>
        <Dialog.Close>닫기</Dialog.Close>
      </Dialog.Popup>
    </Dialog.Portal>
  )
}

describe('실제 Dialog의 마운트 수명', () => {
  it('닫기 애니메이션의 완료 신호 전까지 ending 속성을 가진 팝업이 남는다', async () => {
    let finishExit: () => void = () => { throw new Error('완료 신호가 준비되지 않았습니다.') }
    const exit = new Promise<void>((resolve) => { finishExit = resolve })
    const completed = vi.fn()
    const getAnimations = vi.fn(() => [{
      finished: exit,
      effect: { getTiming: () => ({ duration: 100, iterations: 1 }) },
      pending: false,
      playState: 'running',
    }])
    render(
      <Dialog.Root defaultOpen onOpenChangeComplete={completed}>
        <Content popupRef={(element) => {
          if (element) Object.defineProperty(element, 'getAnimations', { value: getAnimations })
        }} />
      </Dialog.Root>,
    )
    const popup = screen.getByRole('dialog')
    expect(popup.hasAttribute('data-starting-style')).toBe(false)

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '닫기' })) })
    await act(async () => { vi.advanceTimersToNextFrame() })

    expect(getAnimations).toHaveBeenCalled()
    expect(popup.isConnected).toBe(true)
    expect(popup.hidden).toBe(false)
    expect(popup.hasAttribute('data-closed')).toBe(true)
    expect(popup.hasAttribute('data-ending-style')).toBe(true)
    expect(completed).not.toHaveBeenCalledWith(false)

    await act(async () => { finishExit() })

    expect(popup.isConnected).toBe(false)
    expect(completed).toHaveBeenCalledWith(false)
  })

  it('닫힌 팝업을 열면 starting 속성이 붙고 다음 프레임에 사라진다', async () => {
    render(
      <Dialog.Root>
        <Dialog.Trigger>열기</Dialog.Trigger>
        <Content />
      </Dialog.Root>,
    )

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '열기' })) })

    const popup = screen.getByRole('dialog')
    expect(popup.hasAttribute('data-starting-style')).toBe(true)
    expect(popup.hasAttribute('data-open')).toBe(true)

    await act(async () => { vi.advanceTimersToNextFrame() })

    expect(popup.hasAttribute('data-starting-style')).toBe(false)
  })

  it('preventUnmountOnClose로 남긴 팝업은 unmount 액션으로 한 번만 제거된다', async () => {
    const actions = createRef<Dialog.Root.Actions>()
    const completed = vi.fn()
    render(
      <Dialog.Root defaultOpen actionsRef={actions} onOpenChangeComplete={completed}
        onOpenChange={(open, details) => { if (!open) details.preventUnmountOnClose() }}>
        <Content />
      </Dialog.Root>,
    )
    const popup = screen.getByRole('dialog')

    await act(async () => { actions.current?.close() })

    expect(popup.isConnected).toBe(true)
    expect(popup.hasAttribute('data-ending-style')).toBe(true)
    expect(completed).not.toHaveBeenCalledWith(false)

    await act(async () => {
      actions.current?.unmount()
      actions.current?.unmount()
    })

    expect(popup.isConnected).toBe(false)
    expect(completed.mock.calls.filter(([open]) => open === false)).toHaveLength(1)
  })

  it('열린 상태에서 unmount만 호출하면 팝업을 닫거나 종료 완료를 알리지 않는다', async () => {
    const actions = createRef<Dialog.Root.Actions>()
    const completed = vi.fn()
    render(
      <Dialog.Root defaultOpen actionsRef={actions} onOpenChangeComplete={completed}>
        <Content />
      </Dialog.Root>,
    )
    const popup = screen.getByRole('dialog')

    await act(async () => { actions.current?.unmount() })

    expect(screen.getByRole('dialog')).toBe(popup)
    expect(popup.hasAttribute('data-open')).toBe(true)
    expect(completed).not.toHaveBeenCalledWith(false)
  })
})
