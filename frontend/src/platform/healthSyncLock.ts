import type { HcType } from './healthConnect'
import { durableLock, LeaseLostError } from './healthDurableLock'

/**
 * The serialization point for every path that reads or commits a Health Connect token. Two layers:
 *
 * 1. In-context FIFO (this module). Within one JavaScript context, runs for a type queue in order
 *    (queue.shift). The common case never touches storage for a wait.
 * 2. Cross-context lock (healthDurableLock.ts). Once a run is first in its context's queue, it takes the
 *    durable per-type lock (Web Locks, or an IndexedDB lease), so a second WebView or tab cannot run the
 *    same workflow at the same time.
 *
 * The whole workflow sits inside both: acquire, read token and window, page, upload, commit, release.
 * Everything a run derives from committed state must be derived inside the lock, after the grant.
 *
 * Policy: a run waits at most `timeoutMs` (default 60 s) across both layers, measured from the call.
 * - It then resolves BUSY and does nothing: no read, push or commit.
 * - An aborted wait (signal) resolves CANCELLED and does nothing.
 * - onQueued(position) fires when the run joins the in-context queue (1-based). A wait on another context
 *   shows as the time between onQueued and onGranted.
 * - onGranted() fires once both layers are held, before the task starts.
 * - The durable lock is released after the task on success, error and abort alike, before the next
 *   in-context run is handed the slot.
 * - assertDurableHeld(type) must be called before a commit. It throws if the lease was lost (for example
 *   after a stall past expiry), so a holder that lost its lease commits nothing.
 */

export const BUSY = 'busy' as const
export const CANCELLED = 'cancelled' as const

/** Maximum wait for a type's slot before a run gives up with BUSY. */
export const DEFAULT_LOCK_TIMEOUT_MS = 60_000

export interface LockOptions {
  timeoutMs?: number
  signal?: AbortSignal
  /** Called when the run joins the in-context queue (1-based position). */
  onQueued?: (position: number) => void
  /** Called when both layers are granted, before the task starts. */
  onGranted?: () => void
}

interface Waiter {
  grant: () => void
}

interface TypeState {
  running: boolean
  queue: Waiter[]
}

const states = new Map<HcType, TypeState>()

function stateFor(type: HcType): TypeState {
  let state = states.get(type)
  if (!state) {
    state = { running: false, queue: [] }
    states.set(type, state)
  }
  return state
}

/** The in-context FIFO. Resolves 'granted', BUSY (timed out) or CANCELLED (aborted). */
function acquireInContext(type: HcType, timeoutMs: number, opts: LockOptions): Promise<'granted' | typeof BUSY | typeof CANCELLED> {
  const state = stateFor(type)
  if (opts.signal?.aborted) return Promise.resolve(CANCELLED)
  if (!state.running) {
    state.running = true
    return Promise.resolve('granted')
  }
  return new Promise((resolve) => {
    const finish = (result: 'granted' | typeof BUSY | typeof CANCELLED) => {
      clearTimeout(timer)
      opts.signal?.removeEventListener('abort', onAbort)
      resolve(result)
    }
    const removeSelf = () => {
      const index = state.queue.indexOf(waiter)
      if (index >= 0) state.queue.splice(index, 1)
    }
    const onAbort = () => {
      removeSelf()
      finish(CANCELLED)
    }
    const waiter: Waiter = { grant: () => finish('granted') }
    const timer = setTimeout(() => {
      removeSelf()
      finish(BUSY)
    }, timeoutMs)

    state.queue.push(waiter)
    opts.signal?.addEventListener('abort', onAbort, { once: true })
    opts.onQueued?.(state.queue.length)
  })
}

/** Hands the in-context slot to the next waiter, or frees it. */
function releaseInContext(type: HcType): void {
  const state = stateFor(type)
  const next = state.queue.shift()
  if (next) {
    next.grant()
  } else {
    state.running = false
  }
}

/**
 * Runs `task` while holding the type's in-context slot and its cross-context lock. Returns BUSY or
 * CANCELLED without running the task when the wait ends that way.
 */
export async function withTypeLock<T>(
  type: HcType,
  task: () => Promise<T>,
  opts: LockOptions = {},
): Promise<T | typeof BUSY | typeof CANCELLED> {
  const timeoutMs = opts.timeoutMs ?? DEFAULT_LOCK_TIMEOUT_MS
  const deadline = Date.now() + timeoutMs
  const local = await acquireInContext(type, timeoutMs, opts)
  if (local !== 'granted') return local

  try {
    const lock = durableLock()
    const durable = await lock.acquire(type, { deadline, signal: opts.signal })
    if (durable === 'timeout') return BUSY
    if (durable === 'aborted') return CANCELLED
    opts.onGranted?.()
    try {
      return await task()
    } finally {
      await lock.release(type)
    }
  } finally {
    releaseInContext(type)
  }
}

/** Throws unless this context still holds the type's cross-context lock. Call before every commit. */
export async function assertDurableHeld(type: HcType): Promise<void> {
  await durableLock().assertHeld(type)
}

export { LeaseLostError }
