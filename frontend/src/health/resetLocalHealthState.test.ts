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
import { resetLocalHealthState } from './healthSyncRuntime'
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
})
