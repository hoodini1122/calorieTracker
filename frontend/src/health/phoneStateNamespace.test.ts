import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { clearTokens, currentSub, resetTokenStorageForTests, saveTokens } from '../auth/tokenStorage'
import {
  IndexedDbPendingStore,
  MapBackedStore,
  NAMESPACE_MARKER,
  emptyPending,
  migrateIndexedDbToNamespace,
  migrateMapBacking,
  namespaceKey,
  planMigration,
  type PendingState,
} from './pendingStore'
import { AccountChanged, guardFor, storeFor } from './healthSyncRuntime'
import { HEALTH_DB_NAME, STATE_STORE } from './healthDb'

/**
 * Per-user health state. The user's id (the JWT `sub`) keys every durable item, so one phone can hold several users'
 * state without any of it being read or uploaded under another user's token.
 */

// The jsdom in this test environment has no usable localStorage (the same failure as tokenStorage.test.ts on the base).
// These tests need token storage only to know whose state is current, so an in-memory Storage stands in for it.
const memoryStorage = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (key: string) => memoryStorage.get(key) ?? null,
  setItem: (key: string, value: string) => void memoryStorage.set(key, String(value)),
  removeItem: (key: string) => void memoryStorage.delete(key),
  clear: () => memoryStorage.clear(),
  key: () => null,
  get length() {
    return memoryStorage.size
  },
})

/** A token whose payload carries the given `sub`. The signature is not checked by the client, so a stub is enough. */
function tokenFor(sub: string): string {
  const payload = btoa(JSON.stringify({ sub }))
  return `header.${payload}.signature`
}

async function signInAs(sub: string): Promise<void> {
  await saveTokens({ accessToken: tokenFor(sub), refreshToken: `r-${sub}`, tokenType: 'Bearer', expiresIn: 900 })
}

const owed = (id: string): PendingState => ({
  batches: [{ batchId: `batch-${id}`, type: 'HEART_RATE', records: [{ id }] } as never],
  cursor: `cursor-${id}`,
  passOpen: true,
  backfill: null,
})

async function clearAllStateDb(): Promise<void> {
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

async function rawIdbWrite(entries: Record<string, unknown>): Promise<void> {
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
    for (const [key, value] of Object.entries(entries)) tx.objectStore(STATE_STORE).put(value, key)
    tx.oncomplete = () => resolve()
  })
  db.close()
}

async function rawIdbKeys(): Promise<string[]> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(HEALTH_DB_NAME, 3)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  const keys = await new Promise<string[]>((resolve) => {
    const tx = db.transaction(STATE_STORE, 'readonly')
    const request = tx.objectStore(STATE_STORE).getAllKeys()
    request.onsuccess = () => resolve((request.result as IDBValidKey[]).map(String))
  })
  db.close()
  return keys
}

beforeEach(async () => {
  resetTokenStorageForTests()
  await clearTokens()
  await clearAllStateDb()
})

describe('the signed-in user id', () => {
  it('is the token sub, and nothing when there is no usable token', async () => {
    await signInAs('103948576')
    expect(currentSub()).toBe('103948576')

    await clearTokens()
    expect(currentSub()).toBeNull()
  })

  it('refuses a sub that is not a plain identifier', async () => {
    await saveTokens({ accessToken: tokenFor('a|b'), refreshToken: 'r', tokenType: 'Bearer', expiresIn: 900 })
    expect(currentSub()).toBeNull()
  })
})

describe('per-user durable state (IndexedDB)', () => {
  it('a user never sees another user’s owed batches, uploaded map, last success, deferred queue or erase floor', async () => {
    const a = new IndexedDbPendingStore('user-a')
    const b = new IndexedDbPendingStore('user-b')
    await a.save('HEART_RATE', owed('a'))
    await a.saveUploaded('HEART_RATE', { 'rec-a': { lastModified: 'lm-a', start: '2026-12-18T06:00:00Z' } })
    await a.setLastSuccessAt('HEART_RATE', 1000)
    await a.saveDeferred('HEART_RATE', [{ id: 'rec-a' } as never])
    await a.setErasedAt(2000)

    expect(await b.load('HEART_RATE')).toBeNull()
    expect(await b.uploaded('HEART_RATE')).toEqual({})
    expect(await b.lastSuccessAt('HEART_RATE')).toBeNull()
    expect(await b.deferred('HEART_RATE')).toEqual([])
    expect(await b.erasedAt()).toBeNull()
  })

  it('a restart with the same user keeps the owed batches and the erase floor', async () => {
    await new IndexedDbPendingStore('user-a').save('HEART_RATE', owed('a'))
    await new IndexedDbPendingStore('user-a').setErasedAt(3000)

    // A new instance is a new process: nothing is held in memory.
    expect(await new IndexedDbPendingStore('user-a').load('HEART_RATE')).toEqual(owed('a'))
    expect(await new IndexedDbPendingStore('user-a').erasedAt()).toBe(3000)
  })

  it('signing out keeps the namespace, so signing back in resumes the owed state', async () => {
    await signInAs('user-a')
    await new IndexedDbPendingStore('user-a').save('HEART_RATE', owed('a'))

    await clearTokens() // sign-out

    expect(await new IndexedDbPendingStore('user-a').load('HEART_RATE')).toEqual(owed('a'))
  })

  it('clearing one user’s namespace removes only that user’s keys', async () => {
    await new IndexedDbPendingStore('user-a').save('HEART_RATE', owed('a'))
    await new IndexedDbPendingStore('user-b').save('HEART_RATE', owed('b'))
    await new IndexedDbPendingStore('user-b').setErasedAt(4000)

    await storeFor('user-a').clearNamespace()

    expect(await new IndexedDbPendingStore('user-a').load('HEART_RATE')).toBeNull()
    expect(await new IndexedDbPendingStore('user-b').load('HEART_RATE')).toEqual(owed('b'))
    expect(await new IndexedDbPendingStore('user-b').erasedAt()).toBe(4000)
    expect((await rawIdbKeys()).filter((key) => key.startsWith('user-a|'))).toEqual([])
  })
})

describe('the one-time migration of pre-namespace state', () => {
  it('keeps the legacy erase floor for the signed-in user and discards the rest', async () => {
    await rawIdbWrite({
      'HEART_RATE:pending': owed('legacy'),
      'HEART_RATE:uploaded': { 'rec-legacy': 'lm' },
      'HEART_RATE:success': 500,
      'HEART_RATE:deferred': [],
      erasedAt: 777,
    })

    await migrateIndexedDbToNamespace('user-m')

    const keys = await rawIdbKeys()
    expect(keys).not.toContain('HEART_RATE:pending')
    expect(keys).not.toContain('HEART_RATE:uploaded')
    expect(keys).not.toContain('erasedAt')
    expect(keys).toContain(namespaceKey('user-m', 'erasedAt'))
    expect(keys).toContain(NAMESPACE_MARKER)
    expect(await new IndexedDbPendingStore('user-m').erasedAt()).toBe(777)
    expect(await new IndexedDbPendingStore('user-m').load('HEART_RATE')).toBeNull()
  })

  it('does not hand the legacy owed batches to any user', async () => {
    await rawIdbWrite({ 'HEART_RATE:pending': owed('legacy') })

    await migrateIndexedDbToNamespace('user-m')
    await migrateIndexedDbToNamespace('user-other')

    expect(await new IndexedDbPendingStore('user-m').load('HEART_RATE')).toBeNull()
    expect(await new IndexedDbPendingStore('user-other').load('HEART_RATE')).toBeNull()
  })

  it('runs once: a second run does nothing, even when legacy keys appear after the marker', async () => {
    await rawIdbWrite({ erasedAt: 10 })
    await migrateIndexedDbToNamespace('user-m')

    await rawIdbWrite({ 'HEART_RATE:pending': owed('late') })
    await migrateIndexedDbToNamespace('user-m')

    expect(await rawIdbKeys()).toContain('HEART_RATE:pending')
  })

  it('keeps device-wide meta keys, including a pending local reset, through the migration', async () => {
    await rawIdbWrite({ 'HEART_RATE:pending': owed('legacy'), 'meta:pendingReset': 'user-a' })

    await migrateIndexedDbToNamespace('user-m')

    const keys = await rawIdbKeys()
    expect(keys).toContain('meta:pendingReset')
    expect(keys).not.toContain('HEART_RATE:pending')
  })

  it('does not overwrite a floor the user already has', () => {
    const plan = planMigration(['erasedAt', 'user-m|erasedAt'], [999, 5000], 'user-m')
    expect(plan.erasedAtFor).toBeNull()
    expect(plan.remove).toEqual(['erasedAt'])
  })

  it('the in-memory store follows the same rules', () => {
    const backing = new Map<string, string>([
      ['HEART_RATE:pending', JSON.stringify(owed('legacy'))],
      ['erasedAt', JSON.stringify(42)],
    ])

    migrateMapBacking(backing, 'user-m')

    expect([...backing.keys()].sort()).toEqual([NAMESPACE_MARKER, 'user-m|erasedAt'].sort())
    expect(new MapBackedStore('user-m', backing)).toBeDefined()
  })
})

describe('an account change never sends a batch under another token', () => {
  it('the guard refuses to post once the signed-in user is no longer the pass’s user', async () => {
    await signInAs('user-a')
    const post = vi.fn(async () => 200)
    const guardedPost = guardFor('user-a', post)

    expect(await guardedPost()).toBe(200)

    await signInAs('user-b')

    expect(() => guardedPost()).toThrow(AccountChanged)
    expect(post).toHaveBeenCalledTimes(1)
  })

  it('the guard refuses when nobody is signed in', async () => {
    await signInAs('user-a')
    const post = vi.fn(async () => 200)
    const guardedPost = guardFor('user-a', post)

    await clearTokens()

    expect(() => guardedPost()).toThrow(AccountChanged)
    expect(post).not.toHaveBeenCalled()
  })
})

describe('state types are unchanged', () => {
  it('an empty state is still the empty state', () => {
    expect(emptyPending()).toEqual({ batches: [], cursor: null, passOpen: false, backfill: null })
  })
})
