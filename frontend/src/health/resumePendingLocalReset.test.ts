import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * A reset that did not complete leaves a marker in the health database. The next app open finishes it, and the marker
 * is removed only when it does. A closed browser between the server's 202 and the reset is the same case.
 */

vi.mock('../platform/healthConnect', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../platform/healthConnect')>()
  return {
    ...actual,
    clearChangeTokens: vi.fn(async () => {}),
    revokeAllPermissions: vi.fn(async () => {}),
  }
})

vi.mock('./syncHealth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./syncHealth')>()
  return { ...actual, waitForInFlightPass: vi.fn(async () => {}) }
})

import * as hc from '../platform/healthConnect'
import {
  IndexedDbPendingStore,
  clearPendingLocalReset,
  emptyPending,
  getPendingLocalReset,
  setPendingLocalReset,
} from './pendingStore'
import { resumePendingLocalReset } from './healthSyncRuntime'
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
  vi.clearAllMocks()
  await clearStateDb()
})

describe('resumePendingLocalReset', () => {
  it('does nothing when no reset is owed', async () => {
    expect(await resumePendingLocalReset()).toBe('none')
    expect(hc.clearChangeTokens).not.toHaveBeenCalled()
  })

  it('finishes an owed reset on open, then removes the marker', async () => {
    await new IndexedDbPendingStore('user-a').save('HEART_RATE', { ...emptyPending(), cursor: 'left-behind' })
    await setPendingLocalReset('user-a')

    expect(await resumePendingLocalReset()).toBe('done')

    expect(await new IndexedDbPendingStore('user-a').load('HEART_RATE')).toBeNull()
    expect(hc.clearChangeTokens).toHaveBeenCalledWith('user-a')
    expect(await getPendingLocalReset()).toBeNull()
  })

  it('a failed resume keeps the marker, so the next open tries again', async () => {
    await setPendingLocalReset('user-a')
    vi.mocked(hc.clearChangeTokens).mockRejectedValueOnce(new Error('plugin unavailable'))

    expect(await resumePendingLocalReset()).toBe('failed')
    expect(await getPendingLocalReset()).toBe('user-a')

    expect(await resumePendingLocalReset()).toBe('done')
    expect(await getPendingLocalReset()).toBeNull()
  })

  it('the marker is device bookkeeping: clearing it leaves every user’s state alone', async () => {
    await new IndexedDbPendingStore('user-b').save('HEART_RATE', { ...emptyPending(), cursor: 'b' })
    await setPendingLocalReset('user-a')
    await clearPendingLocalReset()

    expect((await new IndexedDbPendingStore('user-b').load('HEART_RATE'))?.cursor).toBe('b')
  })
})
