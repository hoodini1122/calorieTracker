import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * The crash window of account deletion, with the real pending store, the real recovery and the real reset. A kill is
 * simulated by leaving a step unresolved (the process never got further); a restart is a call to recovery on open.
 */

vi.mock('../platform/healthConnect', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../platform/healthConnect')>()
  return {
    ...actual,
    clearChangeTokens: vi.fn(async () => {}),
    revokeAllPermissions: vi.fn(async () => {}),
  }
})

vi.mock('../health/syncHealth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../health/syncHealth')>()
  return { ...actual, waitForInFlightPass: vi.fn(async () => {}) }
})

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
import { deleteAccount, UNKNOWN_OUTCOME_MESSAGE, type DeleteAccountDeps } from './deleteAccount'
import {
  IndexedDbPendingStore,
  clearPendingLocalReset,
  emptyPending,
  getPendingLocalReset,
  setPendingLocalReset,
} from '../health/pendingStore'
import { resetLocalHealthState, resumePendingLocalReset } from '../health/healthSyncRuntime'
import { HEALTH_DB_NAME, STATE_STORE } from '../health/healthDb'

/** A definitive refusal, as the client raises it for a 4xx. */
const REFUSAL = Object.assign(new Error('deletion refused (400)'), { name: 'AccountDeletionRefused' })

const tick = () => new Promise((done) => setTimeout(done, 20))
const never = <T = void>() => new Promise<T>(() => {})

function realDeps(overrides: Partial<DeleteAccountDeps> = {}): DeleteAccountDeps {
  return {
    currentSub: () => 'user-a',
    markIntent: (sub) => setPendingLocalReset(sub, 'intent'),
    requestDeletion: async () => {},
    clearPending: clearPendingLocalReset,
    markAccepted: (sub) => setPendingLocalReset(sub, 'accepted'),
    resetLocalHealthState,
    clearTokens: async () => {},
    clearQueries: () => {},
    navigateToDeleted: () => {},
    isRefusal: (error) => error === REFUSAL,
    ...overrides,
  }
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

describe('the crash window, with the intent written before the request', () => {
  it('killed after the intent is written and before any answer: the marker survives, and recovery runs nothing', async () => {
    await new IndexedDbPendingStore('user-a').save('HEART_RATE', { ...emptyPending(), cursor: 'kept' })

    void deleteAccount(realDeps({ requestDeletion: () => never() }))
    await tick()

    expect(await getPendingLocalReset()).toEqual({ sub: 'user-a', state: 'intent' })

    // Restart: recovery on open. The intent alone clears nothing and revokes nothing.
    expect(await resumePendingLocalReset()).toBe('intent')
    expect((await new IndexedDbPendingStore('user-a').load('HEART_RATE'))?.cursor).toBe('kept')
    expect(hc.revokeAllPermissions).not.toHaveBeenCalled()
  })

  it('a later definitive refusal removes the intent', async () => {
    void deleteAccount(realDeps({ requestDeletion: () => never() }))
    await tick()

    const retry = await deleteAccount(
      realDeps({
        requestDeletion: async () => {
          throw REFUSAL
        },
      }),
    )

    expect(retry.ok).toBe(false)
    expect(await getPendingLocalReset()).toBeNull()
  })

  it('an unknown outcome (network failure) keeps the intent and claims nothing it does not know', async () => {
    const result = await deleteAccount(
      realDeps({
        requestDeletion: async () => {
          throw new TypeError('Failed to fetch')
        },
      }),
    )

    expect(result).toEqual({ ok: false, message: UNKNOWN_OUTCOME_MESSAGE })
    expect((await getPendingLocalReset())?.state).toBe('intent')
  })

  it('an intent is not settled by the same user signing in again: the device keeps it, and clears nothing', async () => {
    await new IndexedDbPendingStore('user-a').save('HEART_RATE', { ...emptyPending(), cursor: 'kept' })
    await deleteAccount(
      realDeps({
        requestDeletion: async () => {
          throw new TypeError('Failed to fetch')
        },
      }),
    )
    memory.set('nutritrack.accessToken', `h.${btoa(JSON.stringify({ sub: 'user-a' }))}.s`)

    expect(await resumePendingLocalReset()).toBe('intent')
    expect((await getPendingLocalReset())?.state).toBe('intent')
    expect((await new IndexedDbPendingStore('user-a').load('HEART_RATE'))?.cursor).toBe('kept')
  })
})

describe('the crash window, with the server answer received', () => {
  it('killed after the 202 and before the reset: the accepted marker survives, and recovery completes the clear', async () => {
    const store = new IndexedDbPendingStore('user-a')
    await store.save('HEART_RATE', { ...emptyPending(), cursor: 'owed' })
    await store.setErasedAt(1234)

    void deleteAccount(realDeps({ resetLocalHealthState: () => never() }))
    await tick()

    expect(await getPendingLocalReset()).toEqual({ sub: 'user-a', state: 'accepted' })

    // Restart: recovery on open runs the reset and the revoke.
    expect(await resumePendingLocalReset()).toBe('done')

    expect(await new IndexedDbPendingStore('user-a').load('HEART_RATE')).toBeNull()
    expect(hc.clearChangeTokens).toHaveBeenCalledWith('user-a')
    expect(hc.revokeAllPermissions).toHaveBeenCalledTimes(1)
    expect(await getPendingLocalReset()).toBeNull()
  })

  it('a completed flow leaves no marker behind', async () => {
    const result = await deleteAccount(realDeps())

    expect(result).toEqual({ ok: true, localResetComplete: true })
    expect(await getPendingLocalReset()).toBeNull()
  })
})
