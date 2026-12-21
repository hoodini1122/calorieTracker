import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * The single local reset path for account deletion. It must stop the in-flight pass before it clears anything, clear
 * only the one user's namespace and native tokens, and revoke the Health Connect permissions once.
 */

const order = vi.hoisted(() => [] as string[])

vi.mock('../platform/healthConnect', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../platform/healthConnect')>()
  return {
    ...actual,
    clearChangeTokens: vi.fn(async () => {
      order.push('clearChangeTokens')
    }),
    revokeAllPermissions: vi.fn(async () => {
      order.push('revokeAllPermissions')
    }),
  }
})

vi.mock('./syncHealth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./syncHealth')>()
  return {
    ...actual,
    waitForInFlightPass: vi.fn(async () => {
      order.push('waitForInFlightPass')
    }),
  }
})

import * as hc from '../platform/healthConnect'
import { IndexedDbPendingStore, emptyPending } from './pendingStore'
import { resetLocalHealthState, withEveryTypeLock } from './healthSyncRuntime'
import { BUSY, withTypeLock } from '../platform/healthSyncLock'
import { HEALTH_DB_NAME, STATE_STORE } from './healthDb'

async function clearStateDb(): Promise<void> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(HEALTH_DB_NAME, 3)
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STATE_STORE)) request.result.createObjectStore(STATE_STORE)
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  await new Promise<void>((resolve) => {
    const tx = db.transaction(STATE_STORE, 'readwrite')
    tx.objectStore(STATE_STORE).clear()
    tx.oncomplete = () => resolve()
  })
  db.close()
}

beforeEach(async () => {
  order.length = 0
  vi.clearAllMocks()
  await clearStateDb()
})

describe('resetLocalHealthState', () => {
  it('clears this user’s namespace and no other user’s', async () => {
    const a = new IndexedDbPendingStore('user-a')
    const b = new IndexedDbPendingStore('user-b')
    await a.save('HEART_RATE', { ...emptyPending(), cursor: 'a-cursor' })
    await a.setErasedAt(1000)
    await b.save('HEART_RATE', { ...emptyPending(), cursor: 'b-cursor' })
    await b.setErasedAt(2000)

    await resetLocalHealthState('user-a')

    expect(await new IndexedDbPendingStore('user-a').load('HEART_RATE')).toBeNull()
    expect(await new IndexedDbPendingStore('user-a').erasedAt()).toBeNull()
    expect((await new IndexedDbPendingStore('user-b').load('HEART_RATE'))?.cursor).toBe('b-cursor')
    expect(await new IndexedDbPendingStore('user-b').erasedAt()).toBe(2000)
  })

  it('clears this user’s native tokens once and revokes the permissions once', async () => {
    await resetLocalHealthState('user-a')

    expect(hc.clearChangeTokens).toHaveBeenCalledTimes(1)
    expect(hc.clearChangeTokens).toHaveBeenCalledWith('user-a')
    expect(hc.revokeAllPermissions).toHaveBeenCalledTimes(1)
  })

  it('waits for the in-flight pass to settle before anything is cleared', async () => {
    await resetLocalHealthState('user-a')

    expect(order).toEqual(['waitForInFlightPass', 'clearChangeTokens', 'revokeAllPermissions'])
    expect(order.indexOf('waitForInFlightPass')).toBeLessThan(order.indexOf('clearChangeTokens'))
  })

  /**
   * Another tab or WebView holds one type's lock: it is between reading and uploading for that type. The reset must not
   * clear while that holder runs, and must clear once the holder releases.
   */
  it('waits for a holder in another context, clears nothing while it holds, and clears after it releases', async () => {
    const a = new IndexedDbPendingStore('user-a')
    await a.save('HEART_RATE', { ...emptyPending(), cursor: 'before-the-reset' })

    let release!: () => void
    // Started, not awaited: the holder keeps the lock until release() is called.
    void navigator.locks.request(
      'nutritrack-health-sync:HEART_RATE',
      { mode: 'exclusive' },
      () => new Promise<void>((done) => (release = done)),
    )
    await new Promise((done) => setTimeout(done, 0))

    const reset = resetLocalHealthState('user-a')
    await new Promise((done) => setTimeout(done, 50))

    expect((await a.load('HEART_RATE'))?.cursor).toBe('before-the-reset')
    expect(hc.clearChangeTokens).not.toHaveBeenCalled()

    release()
    await reset

    expect(await a.load('HEART_RATE')).toBeNull()
    expect(hc.clearChangeTokens).toHaveBeenCalledWith('user-a')
  })

  it('reports busy and does not run the task when a type lock cannot be taken in time', async () => {
    let release!: () => void
    void navigator.locks.request(
      'nutritrack-health-sync:STEPS',
      { mode: 'exclusive' },
      () => new Promise<void>((done) => (release = done)),
    )
    await new Promise((done) => setTimeout(done, 0))
    const task = vi.fn(async () => true)

    const outcome = await withEveryTypeLock(task, { timeoutMs: 30 })

    expect(outcome).toBe(BUSY)
    expect(task).not.toHaveBeenCalled()
    release()
  })

  /**
   * The boundary the review named: the clear is done, the revoke is still running, and a pass that was waiting for a
   * type's lock is first in line. It must not upload. It runs only after the revoke has finished.
   */
  it('a pass queued at the boundary cannot upload until the Health Connect revoke has finished', async () => {
    let finishRevoke!: () => void
    vi.mocked(hc.revokeAllPermissions).mockImplementationOnce(
      () => new Promise<void>((done) => (finishRevoke = done)),
    )
    const events: string[] = []

    const reset = resetLocalHealthState('user-a')
    await new Promise((done) => setTimeout(done, 50))
    // The reset is now in the revoke, holding every type's lock.
    const queuedPass = withTypeLock(
      'HEART_RATE',
      async () => {
        events.push('upload')
        return 'uploaded'
      },
      { timeoutMs: 5_000 },
    )
    await new Promise((done) => setTimeout(done, 50))

    expect(events).toEqual([])
    finishRevoke()
    await reset
    expect(await queuedPass).toBe('uploaded')
    expect(events).toEqual(['upload'])
  })
})
