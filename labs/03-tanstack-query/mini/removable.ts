import { environmentManager } from './environmentManager'
import { timeoutManager } from './timeoutManager'

export abstract class Removable {
  gcTime = 0
  private gcTimer?: ReturnType<typeof setTimeout>
  protected updateGcTime(value?: number) {
    this.gcTime = Math.max(this.gcTime, value ?? (environmentManager.isServer() ? Infinity : 300_000))
  }
  protected scheduleGc() {
    this.clearGcTimeout()
    if (Number.isFinite(this.gcTime) && this.gcTime >= 0) {
      this.gcTimer = timeoutManager.setTimeout(() => this.optionalRemove(), this.gcTime)
    }
  }
  protected clearGcTimeout() {
    timeoutManager.clearTimeout(this.gcTimer)
    this.gcTimer = undefined
  }
  destroy() { this.clearGcTimeout() }
  protected abstract optionalRemove(): void
}
