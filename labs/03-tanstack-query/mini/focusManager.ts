import { Subscribable } from './subscribable'

export class FocusManager extends Subscribable<(focused: boolean) => void> {
  private focused?: boolean
  private cleanup?: () => void
  private setup = (notify: () => void): (() => void) | undefined => {
    if (typeof window === 'undefined') { return }
    window.addEventListener('visibilitychange', notify)
    return () => window.removeEventListener('visibilitychange', notify)
  }
  protected override onSubscribe() {
    if (!this.cleanup) {
      this.cleanup = this.setup(() => this.emit())
    }
  }
  protected override onUnsubscribe() {
    if (!this.hasListeners()) {
      this.cleanup?.()
      this.cleanup = undefined
    }
  }
  isFocused() {
    return this.focused ?? globalThis.document?.visibilityState !== 'hidden'
  }
  setFocused(focused?: boolean) {
    if (this.focused !== focused) {
      this.focused = focused
      this.emit()
    }
  }
  private emit() {
    this.listeners.forEach((listener) => listener(this.isFocused()))
  }
}
export const focusManager = new FocusManager()
