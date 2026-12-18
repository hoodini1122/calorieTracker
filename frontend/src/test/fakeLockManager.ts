/**
 * An in-memory navigator.locks for tests, with Web Locks semantics for exclusive locks:
 * - requests are granted in FIFO order per name;
 * - the lock is held while the callback's promise is pending, and released when it settles (or throws);
 * - an AbortSignal cancels a request that is still waiting (AbortError);
 * - forceRelease(name) simulates the browser releasing a lock whose holder's context went away. The
 *   stale holder's later settlement is ignored, as it is in the browser.
 */
interface Waiter {
  name: string
  start: () => void
  cancel: () => void
}

export class FakeLockManager {
  private held = new Map<string, symbol>()
  private queues = new Map<string, Waiter[]>()

  request(
    name: string,
    options: { mode?: 'exclusive'; signal?: AbortSignal } = {},
    callback: () => Promise<unknown> | unknown,
  ): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const abortError = () => new DOMException('The request was aborted.', 'AbortError')
      if (options.signal?.aborted) {
        reject(abortError())
        return
      }
      const waiter: Waiter = {
        name,
        start: () => {
          const token = Symbol(name)
          this.held.set(name, token)
          Promise.resolve()
            .then(() => callback())
            .then(resolve, reject)
            .finally(() => {
              if (this.held.get(name) === token) {
                this.held.delete(name)
                this.next(name)
              }
            })
        },
        cancel: () => {
          this.remove(waiter)
          reject(abortError())
        },
      }
      options.signal?.addEventListener('abort', () => waiter.cancel(), { once: true })
      const queue = this.queues.get(name) ?? []
      queue.push(waiter)
      this.queues.set(name, queue)
      this.next(name)
    })
  }

  /** Test hook: the browser releases a lock whose holder context went away. */
  forceRelease(name: string): void {
    this.held.delete(name)
    this.next(name)
  }

  isHeld(name: string): boolean {
    return this.held.has(name)
  }

  private remove(waiter: Waiter) {
    const queue = this.queues.get(waiter.name)
    if (!queue) return
    const index = queue.indexOf(waiter)
    if (index >= 0) queue.splice(index, 1)
  }

  private next(name: string) {
    if (this.held.has(name)) return
    const waiter = this.queues.get(name)?.shift()
    waiter?.start()
  }
}

export function installFakeLockManager(): FakeLockManager {
  const manager = new FakeLockManager()
  if (typeof navigator !== 'undefined' && !(navigator as Navigator & { locks?: unknown }).locks) {
    Object.defineProperty(navigator, 'locks', { value: manager, configurable: true })
  }
  return manager
}
