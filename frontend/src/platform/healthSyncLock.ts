import type { HcType } from './healthConnect'

/**
 * The one serialization point for every path that reads or commits a Health Connect token.
 *
 * Backfill and incremental sync both go through withTypeLock, so for one record type at most one run
 * reads a cursor, pages, pushes and commits at a time, whichever entry point it came from.
 *
 * Everything a run derives from committed state (the cursor, and any window computed from it or from
 * the clock) must be derived inside the slot, after it is granted. Deriving it before the wait is the
 * stale-window bug: a queued run could then commit a token for data it never read.
 *
 * Policy: a run that finds its type busy waits in FIFO order (queue.shift). The wait is observable and
 * cancellable:
 * - onQueued(position) fires when the run joins the queue, with its 1-based position;
 * - onGranted() fires when the slot is handed over, before the task starts;
 * - signal aborts the wait; the run then resolves CANCELLED and does nothing: no read, push or commit;
 * - if the wait exceeds timeoutMs (default 60 s), the run resolves BUSY and does nothing.
 * Queueing beat coalescing (runs can differ in window and operation) and beat an immediate BUSY
 * (callers would spin or drop the sync). Only the observability is new; the wait policy is unchanged.
 *
 * JavaScript is single-threaded, so grant, timeout and abort are serial. A waiter that times out or
 * aborts removes itself from the queue; release() either hands the slot to the next waiter or frees it.
 * The slot is released on success, error and abort alike.
 */

export const BUSY = 'busy' as const
export const CANCELLED = 'cancelled' as const

/** Maximum wait for a type's slot before a run gives up with BUSY. */
export const DEFAULT_LOCK_TIMEOUT_MS = 60_000

export interface LockOptions {
  timeoutMs?: number
  signal?: AbortSignal
  /** Called when the run joins the queue; position is 1-based (1 = next in line). */
  onQueued?: (position: number) => void
  /** Called when the slot is granted, before the task starts. */
  onGranted?: () => void
}

interface Waiter {
  grant: () => void
  cancel: () => void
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

/** Resolves 'granted', 'busy' (timed out) or 'cancelled' (aborted). */
function acquire(type: HcType, opts: LockOptions): Promise<'granted' | typeof BUSY | typeof CANCELLED> {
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
    const waiter: Waiter = {
      grant: () => finish('granted'),
      cancel: () => {},
    }
    const timer = setTimeout(() => {
      removeSelf()
      finish(BUSY)
    }, opts.timeoutMs ?? DEFAULT_LOCK_TIMEOUT_MS)

    state.queue.push(waiter)
    opts.signal?.addEventListener('abort', onAbort, { once: true })
    opts.onQueued?.(state.queue.length)
  })
}

/** Hands the slot to the next waiter, or frees it. */
function release(type: HcType): void {
  const state = stateFor(type)
  const next = state.queue.shift()
  if (next) {
    next.grant()
  } else {
    state.running = false
  }
}

/**
 * Runs `task` while holding the type's slot. Returns BUSY (timed out) or CANCELLED (aborted) without
 * running the task. The slot is released on success, error and abort alike.
 */
export async function withTypeLock<T>(
  type: HcType,
  task: () => Promise<T>,
  opts: LockOptions = {},
): Promise<T | typeof BUSY | typeof CANCELLED> {
  const outcome = await acquire(type, opts)
  if (outcome !== 'granted') return outcome
  try {
    opts.onGranted?.()
    return await task()
  } finally {
    release(type)
  }
}
