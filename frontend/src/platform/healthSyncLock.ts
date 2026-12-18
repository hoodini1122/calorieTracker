import type { HcType } from './healthConnect'

/**
 * The one serialization point for every path that reads or commits a Health Connect token.
 *
 * Backfill and incremental sync both go through withTypeLock, so for one record type at most one
 * run reads a cursor, pages, pushes and commits at a time, whichever entry point it came from.
 *
 * BUSY policy: a run that finds its type busy waits in a FIFO queue, for at most `timeoutMs`
 * (default 60 s). It then resolves BUSY and does nothing: no read, no push, no commit.
 * - Why queue and not coalesce: two runs can have different windows and operations, so one cannot
 *   stand in for the other. Why queue and not "return BUSY at once": a caller that only gets BUSY
 *   has to spin or drop the sync. A bounded wait gives the in-flight run time to finish.
 * - Why it cannot commit a stale token: the cursor is read inside the lock (the readToken and
 *   readPage callbacks are called only after the slot is held). A queued run therefore reads the
 *   token the previous run committed, and its own commit moves the token forward from there.
 * - The wait is observable: a timed-out run returns BUSY with no side effects, so the caller can
 *   reschedule it. Different types never wait for each other.
 */

export const BUSY = 'busy' as const

/** Maximum wait for a type's slot before a run gives up with BUSY. */
export const DEFAULT_LOCK_TIMEOUT_MS = 60_000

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

/** Resolves true when the slot is granted, false when the wait times out. */
function acquire(type: HcType, timeoutMs: number): Promise<boolean> {
  const state = stateFor(type)
  if (!state.running) {
    state.running = true
    return Promise.resolve(true)
  }
  return new Promise<boolean>((resolve) => {
    const waiter: Waiter = {
      grant: () => {
        clearTimeout(timer)
        resolve(true)
      },
    }
    const timer = setTimeout(() => {
      const index = state.queue.indexOf(waiter)
      if (index >= 0) state.queue.splice(index, 1)
      resolve(false)
    }, timeoutMs)
    state.queue.push(waiter)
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
 * Runs `task` while holding the type's slot. Returns BUSY when the wait exceeds the timeout; the
 * task does not run in that case. The slot is released on success, error and abort alike.
 */
export async function withTypeLock<T>(
  type: HcType,
  task: () => Promise<T>,
  timeoutMs: number = DEFAULT_LOCK_TIMEOUT_MS,
): Promise<T | typeof BUSY> {
  const granted = await acquire(type, timeoutMs)
  if (!granted) return BUSY
  try {
    return await task()
  } finally {
    release(type)
  }
}
