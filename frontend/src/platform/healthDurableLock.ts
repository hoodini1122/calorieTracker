import type { HcType } from './healthConnect'

/**
 * The cross-context lock: one holder per record type across every JavaScript context of the origin (a
 * second WebView, a second launcher instance, another tab). It is navigator.locks (Web Locks), and it is
 * required. There is no fallback.
 *
 * Why required: a holder that stalls cannot lose the lock while it is still running, and the browser
 * releases the lock when the holder's context goes away, so a crashed holder cannot wedge the type. A
 * lease that expires by time can let two holders both upload and both commit, and no local check fixes
 * that without server-side fencing. So where Web Locks is missing, or a request is refused for a
 * restriction reason, the result is 'runtime_unsupported': the type does not sync, read or commit, and
 * the UI shows that state.
 *
 * Web Locks is present in Chromium 99 and later, which covers every Android WebView since early 2022.
 */

export type DurableAcquire = 'granted' | 'timeout' | 'aborted' | 'runtime_unsupported'

export interface DurableLock {
  /** Waits for the lock. Resolves 'granted' once it is held, until release(). */
  acquire(type: HcType, opts: { deadline: number; signal?: AbortSignal }): Promise<DurableAcquire>
  release(type: HcType): void
}

/** The Web Locks manager, if this runtime has one. */
export function lockManager(): LockManagerLike | null {
  if (typeof navigator === 'undefined') return null
  const manager = (navigator as Navigator & { locks?: LockManagerLike }).locks
  return manager && typeof manager.request === 'function' ? manager : null
}

export interface LockManagerLike {
  request(
    name: string,
    options: { mode: 'exclusive'; signal?: AbortSignal },
    callback: () => Promise<unknown> | unknown,
  ): Promise<unknown>
}

/** Errors from a timed-out or aborted request. Anything else is a runtime restriction. */
function isWaitCancellation(error: unknown): boolean {
  // DOMException is not always an Error subclass across runtimes, so check the name only.
  return typeof error === 'object' && error !== null && (error as { name?: unknown }).name === 'AbortError'
}

export class WebLocks implements DurableLock {
  private holders = new Map<HcType, () => void>()

  static available(): boolean {
    return lockManager() !== null
  }

  private name(type: HcType) {
    return `nutritrack-health-sync:${type}`
  }

  acquire(type: HcType, opts: { deadline: number; signal?: AbortSignal }): Promise<DurableAcquire> {
    const manager = lockManager()
    if (!manager) return Promise.resolve('runtime_unsupported')
    if (opts.signal?.aborted) return Promise.resolve('aborted')

    return new Promise<DurableAcquire>((resolve) => {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), Math.max(0, opts.deadline - Date.now()))
      const onAbort = () => controller.abort()
      opts.signal?.addEventListener('abort', onAbort, { once: true })
      const settle = () => {
        clearTimeout(timer)
        opts.signal?.removeEventListener('abort', onAbort)
      }
      manager
        .request(this.name(type), { mode: 'exclusive', signal: controller.signal }, () => {
          settle()
          resolve('granted')
          // The lock is held for as long as this promise is pending; release() settles it.
          return new Promise<void>((done) => this.holders.set(type, done))
        })
        .catch((error: unknown) => {
          settle()
          if (isWaitCancellation(error)) {
            resolve(opts.signal?.aborted ? 'aborted' : 'timeout')
          } else {
            resolve('runtime_unsupported')
          }
        })
    })
  }

  release(type: HcType): void {
    const done = this.holders.get(type)
    this.holders.delete(type)
    done?.()
  }
}

let current: DurableLock | null = null

/** The durable lock for this context. */
export function durableLock(): DurableLock {
  if (!current) current = new WebLocks()
  return current
}

/** Whether this runtime can take the cross-context lock at all. */
export function durableLockSupported(): boolean {
  return WebLocks.available()
}
