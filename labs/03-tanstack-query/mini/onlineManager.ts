import { Subscribable } from './subscribable'

export class OnlineManager extends Subscribable<(online: boolean) => void> {
  private online = true
  private cleanup?: () => void
  protected override onSubscribe() {
    if (!this.cleanup && typeof window !== 'undefined') {
      const online = () => this.setOnline(true)
      const offline = () => this.setOnline(false)
      window.addEventListener('online', online)
      window.addEventListener('offline', offline)
      this.cleanup = () => {
        window.removeEventListener('online', online)
        window.removeEventListener('offline', offline)
      }
    }
  }
  protected override onUnsubscribe() {
    if (!this.hasListeners()) {
      this.cleanup?.()
      this.cleanup = undefined
    }
  }
  isOnline() { return this.online }
  setOnline(online: boolean) {
    if (this.online !== online) {
      this.online = online
      this.listeners.forEach((listener) => listener(online))
    }
  }
}
export const onlineManager = new OnlineManager()
