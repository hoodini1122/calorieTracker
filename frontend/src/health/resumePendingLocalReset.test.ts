import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * A pending reset is settled from the durable marker on app open. Only `accepted` runs the reset and the Health Connect
 * revoke. `intent` runs nothing and is settled by a successful sign-in as the same user.
 */

vi.mock('../platform/healthConnect', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../platform/healthConnect')>()
  return {
    ...actual,
    clearChangeTokens: vi.fn(async () => {}),
    revokeAllPermissions: vi.fn(async () => {}),
    requestPermissions: vi.fn(async () => ({})),
  }
})

vi.mock('./syncHealth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./syncHealth')>()
  return { ...actual, waitForInFlightPass: vi.fn(async () => {}) }
})

// A token store for currentSub(): the jsdom here has no usable localStorage.
const memory = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (key: string) => memory.get(key) ?? null,
  setItem: (key: string, value: string) => void memory.set(key, String(value)),
  removeItem: (key: string) => void memory.delete(key),
  clear: () => memory.clear(),
  key: () => null,
  get length() {
    return memory.size
  },
})

import * as hc from '../platform/healthConnect'
import {
  IndexedDbPendingStore,
  clearPendingLocalReset,
  emptyPending,
  getPendingLocalReset,
  getRevokedByDeletionFlag,
  setPendingLocalReset,
} from './pendingStore'
import { connectHealthPermissions, resumePendingLocalReset } from './healthSyncRuntime'
import { REVOKED_BY_DELETION_SENTENCE, degradedCopy, setRevokedByDeletion } from './healthView'
import { HEALTH_DB_NAME, STATE_STORE } from './healthDb'

/** A token whose sub is the given user, as auth issues it (the user's id). */
function signInAs(sub: string) {
  memory.set('nutritrack.accessToken', `h.${btoa(JSON.stringify({ sub }))}.s`)
}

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
  memory.clear()
  await clearStateDb()
})

describe('resumePendingLocalReset', () => {
  it('does nothing when no reset is pending', async () => {
    expect(await resumePendingLocalReset()).toBe('none')
    expect(hc.clearChangeTokens).not.toHaveBeenCalled()
    expect(hc.revokeAllPermissions).not.toHaveBeenCalled()
  })

  it('an accepted marker finishes the reset and the revoke on open, then removes the marker', async () => {
    await new IndexedDbPendingStore('user-a').save('HEART_RATE', { ...emptyPending(), cursor: 'left-behind' })
    await setPendingLocalReset('user-a', 'accepted')

    expect(await resumePendingLocalReset()).toBe('done')

    expect(await new IndexedDbPendingStore('user-a').load('HEART_RATE')).toBeNull()
    expect(hc.clearChangeTokens).toHaveBeenCalledWith('user-a')
    expect(hc.revokeAllPermissions).toHaveBeenCalledTimes(1)
    expect(await getPendingLocalReset()).toBeNull()
  })

  it('after a deletion revoke, a restart still explains it on the denied cards, until a grant', async () => {
    await setPendingLocalReset('user-a', 'accepted')
    await resumePendingLocalReset()
    // A restart: the in-memory explanation is gone, and the stored flag brings it back.
    setRevokedByDeletion(false)
    expect(await resumePendingLocalReset()).toBe('none')
    expect(degradedCopy({ kind: 'denied' })).toContain(REVOKED_BY_DELETION_SENTENCE)

    vi.mocked(hc.requestPermissions).mockResolvedValueOnce({ HEART_RATE: 'GRANTED' } as hc.HcPermissions)
    await connectHealthPermissions()
    expect(degradedCopy({ kind: 'denied' })).not.toContain(REVOKED_BY_DELETION_SENTENCE)
    expect(await getRevokedByDeletionFlag()).toBe(false)
    setRevokedByDeletion(false)
  })

  it('an intent marker runs nothing: nothing is cleared and nothing is revoked', async () => {
    await new IndexedDbPendingStore('user-a').save('HEART_RATE', { ...emptyPending(), cursor: 'kept' })
    await setPendingLocalReset('user-a', 'intent')

    expect(await resumePendingLocalReset()).toBe('intent')

    expect((await new IndexedDbPendingStore('user-a').load('HEART_RATE'))?.cursor).toBe('kept')
    expect(hc.clearChangeTokens).not.toHaveBeenCalled()
    expect(hc.revokeAllPermissions).not.toHaveBeenCalled()
    expect((await getPendingLocalReset())?.state).toBe('intent')
  })

  it('an intent marker survives a sign-in as the same user: a sign-in does not prove the deletion was not accepted', async () => {
    await new IndexedDbPendingStore('user-a').save('HEART_RATE', { ...emptyPending(), cursor: 'kept' })
    await setPendingLocalReset('user-a', 'intent')
    signInAs('user-a')

    expect(await resumePendingLocalReset()).toBe('intent')

    expect((await getPendingLocalReset())?.state).toBe('intent')
    expect((await new IndexedDbPendingStore('user-a').load('HEART_RATE'))?.cursor).toBe('kept')
    expect(hc.revokeAllPermissions).not.toHaveBeenCalled()
  })

  it('an intent marker is not settled by a different user signing in', async () => {
    await setPendingLocalReset('user-a', 'intent')
    signInAs('user-b')

    expect(await resumePendingLocalReset()).toBe('intent')
    expect((await getPendingLocalReset())?.sub).toBe('user-a')
  })

  it('a failed accepted reset keeps the marker, so the next open tries again', async () => {
    await setPendingLocalReset('user-a', 'accepted')
    vi.mocked(hc.clearChangeTokens).mockRejectedValueOnce(new Error('plugin unavailable'))

    expect(await resumePendingLocalReset()).toBe('failed')
    expect((await getPendingLocalReset())?.state).toBe('accepted')

    expect(await resumePendingLocalReset()).toBe('done')
    expect(await getPendingLocalReset()).toBeNull()
  })

  it('a marker written in the earlier bare-id format is read as accepted', async () => {
    // The format before this change: the bare user id, written only after a 202.
    await new Promise<void>((resolve) => {
      void (async () => {
        const db = await new Promise<IDBDatabase>((ok) => {
          const request = indexedDB.open(HEALTH_DB_NAME, 3)
          request.onsuccess = () => ok(request.result)
        })
        const tx = db.transaction(STATE_STORE, 'readwrite')
        tx.objectStore(STATE_STORE).put('user-old', 'meta:pendingReset')
        tx.oncomplete = () => {
          db.close()
          resolve()
        }
      })()
    })

    expect(await getPendingLocalReset()).toEqual({ sub: 'user-old', state: 'accepted' })
  })

  it('clearing the marker leaves every user’s state alone', async () => {
    await new IndexedDbPendingStore('user-b').save('HEART_RATE', { ...emptyPending(), cursor: 'b' })
    await setPendingLocalReset('user-a', 'accepted')
    await clearPendingLocalReset()

    expect((await new IndexedDbPendingStore('user-b').load('HEART_RATE'))?.cursor).toBe('b')
  })
})
