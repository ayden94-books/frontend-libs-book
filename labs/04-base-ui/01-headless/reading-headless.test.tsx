import { Dialog } from '@base-ui/react/dialog'
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('Dialog의 부분과 문맥', () => {
  it('Root는 자식의 앞에 자체 DOM 래퍼를 만들지 않는다', () => {
    const view = render(
      <Dialog.Root>
        <section data-testid="content">내용</section>
      </Dialog.Root>,
    )

    expect(view.container.children).toHaveLength(1)
    expect(view.container.firstElementChild).toBe(view.getByTestId('content'))
  })

  it('Title과 Description은 같은 Root의 Popup에 이름과 설명을 연결한다', () => {
    const view = render(
      <Dialog.Root defaultOpen modal={false}>
        <Dialog.Portal>
          <Dialog.Popup initialFocus={false} finalFocus={false}>
            <section>
              <Dialog.Title id="settings-title">설정</Dialog.Title>
              <Dialog.Description id="settings-description">표시 방법을 고릅니다</Dialog.Description>
            </section>
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>,
    )

    const popup = view.getByRole('dialog', { name: '설정' })
    expect(popup.getAttribute('aria-labelledby')).toBe('settings-title')
    expect(popup.getAttribute('aria-describedby')).toBe('settings-description')
    expect(view.getByRole('heading').tagName).toBe('H2')
    expect(view.getByRole('heading').className).toBe('')
  })

  it('Title을 Root 밖에서 렌더하면 문맥이 없다는 오류가 난다', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})

    expect(() => render(<Dialog.Title>설정</Dialog.Title>)).toThrow(
      'DialogRootContext is missing',
    )
  })

  it('각 Root의 Title은 다른 Root의 Popup 이름을 덮어쓰지 않는다', () => {
    const view = render(
      <>
        <Dialog.Root defaultOpen modal={false}>
          <Dialog.Portal>
            <Dialog.Popup initialFocus={false} finalFocus={false}>
              <Dialog.Title id="first-title">첫 번째</Dialog.Title>
            </Dialog.Popup>
          </Dialog.Portal>
        </Dialog.Root>
        <Dialog.Root defaultOpen modal={false}>
          <Dialog.Portal>
            <Dialog.Popup initialFocus={false} finalFocus={false}>
              <Dialog.Title id="second-title">두 번째</Dialog.Title>
            </Dialog.Popup>
          </Dialog.Portal>
        </Dialog.Root>
      </>,
    )

    expect(view.getByRole('dialog', { name: '첫 번째' }).getAttribute('aria-labelledby')).toBe('first-title')
    expect(view.getByRole('dialog', { name: '두 번째' }).getAttribute('aria-labelledby')).toBe('second-title')
  })
})
