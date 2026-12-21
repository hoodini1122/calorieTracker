import { describe, expect, it, vi } from 'vitest'
import { WebLocks } from './healthDurableLock'
import { BUSY, CANCELLED, UNSUPPORTED, withTypeLock } from './healthSyncLock'
import type { FakeLockManager } from '../test/fakeLockManager'

/** The Web Locks manager installed for the tests (see test/setup.ts). */
const manager = () => (navigator as Navigator & { locks: FakeLockManager }).locks
const LOCK = 'nutritrack-health-sync:HEART_RATE'
/** Lock hand-over and release settle on the next macrotask. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('Web Locks as the cross-context lock', () => {
  it('grants the lock, and a second context queues behind it until release', async () => {
    const first = new WebLocks()
    const second = new WebLocks()
    const deadline = Date.now() + 2000
    expect(await first.acquire('HEART_RATE', { deadline })).toBe('granted')

    let granted = false
    const waiting = second.acquire('HEART_RATE', { deadline }).then((r) => {
      granted = true
      return r
    })
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(granted).toBe(false)

    first.release('HEART_RATE')
    expect(await waiting).toBe('granted')
    second.release('HEART_RATE')
  })

  it('an aborted signal cancels a queued wait, and the cancelled request never gets the lock', async () => {
    const holder = new WebLocks()
    const waiter = new WebLocks()
    await holder.acquire('HEART_RATE', { deadline: Date.now() + 2000 })
    const controller = new AbortController()
    const waiting = waiter.acquire('HEART_RATE', { deadline: Date.now() + 2000, signal: controller.signal })

    controller.abort()
    expect(await waiting).toBe('aborted')
    holder.release('HEART_RATE')
    await settle()
    await settle()
    expect(manager().isHeld(LOCK)).toBe(false)
  })

  it('releases on success, on a thrown error, and on an aborted task', async () => {
    const ok = await withTypeLock('HEART_RATE', async () => 'ok')
    expect(ok).toBe('ok')
    await settle()
    expect(manager().isHeld(LOCK)).toBe(false)

    await expect(withTypeLock('HEART_RATE', async () => { throw new Error('boom') })).rejects.toThrow('boom')
    await settle()
    expect(manager().isHeld(LOCK)).toBe(false)
    expect(await withTypeLock('HEART_RATE', async () => 'after throw')).toBe('after throw')

    const controller = new AbortController()
    const aborted = withTypeLock(
      'HEART_RATE',
      () =>
        new Promise((_resolve, reject) => {
          controller.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
        }),
      { signal: controller.signal },
    )
    await new Promise((resolve) => setTimeout(resolve, 10))
    controller.abort()
    await expect(aborted).rejects.toThrow('aborted')
    await settle()
    expect(manager().isHeld(LOCK)).toBe(false)
    expect(await withTypeLock('HEART_RATE', async () => 'after abort')).toBe('after abort')
  })

  it('a waiter past the timeout gets BUSY and its task never runs', async () => {
    const holder = new WebLocks()
    await holder.acquire('HEART_RATE', { deadline: Date.now() + 2000 })
    const task = vi.fn(async () => 'never')
    const other = await withTypeLock('HEART_RATE', task, { timeoutMs: 30 })
    expect(other).toBe(BUSY)
    expect(task).not.toHaveBeenCalled()
    holder.release('HEART_RATE')
  })

  it('a request refused for a restriction reason is runtime_unsupported, and the task never runs', async () => {
    const original = manager().request
    manager().request = () => Promise.reject(new DOMException('not allowed', 'NotSupportedError'))
    try {
      const task = vi.fn(async () => 'never')
      expect(await withTypeLock('HEART_RATE', task)).toBe(UNSUPPORTED)
      expect(task).not.toHaveBeenCalled()
    } finally {
      manager().request = original
    }
  })

  it('a cancelled wait reports CANCELLED through withTypeLock', async () => {
    const holder = new WebLocks()
    await holder.acquire('HEART_RATE', { deadline: Date.now() + 2000 })
    const controller = new AbortController()
    const pending = withTypeLock('HEART_RATE', async () => 'never', { signal: controller.signal })
    controller.abort()
    expect(await pending).toBe(CANCELLED)
    holder.release('HEART_RATE')
  })
})
