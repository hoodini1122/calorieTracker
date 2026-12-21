import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { HcChangesPage, HcPermissions, HcType, HcUpsert } from '../platform/healthConnect'
import type { FakeLockManager } from '../test/fakeLockManager'
import type { BatchBody, SyncDeps } from './syncHealth'

/**
 * Two JavaScript contexts are two independent module instances. They share one navigator.locks (the
 * origin's Web Locks) and one IndexedDB database (the owed-state store). Each has its own in-context FIFO
 * and its own module state, as two WebViews would.
 */

const DB = 'nutritrack-health-sync'
const LOCK = 'nutritrack-health-sync:HEART_RATE'
const NOW = Date.parse('2026-12-18T12:00:00Z')

const manager = () => (navigator as Navigator & { locks: FakeLockManager }).locks

const ALL: HcPermissions = {
  STEPS: 'DENIED', DISTANCE: 'DENIED', ACTIVE_CALORIES: 'DENIED', EXERCISE_SESSION: 'DENIED', SLEEP_SESSION: 'DENIED',
  HEART_RATE: 'GRANTED', RESTING_HEART_RATE: 'DENIED', HRV_RMSSD: 'DENIED', OXYGEN_SATURATION: 'DENIED',
  RESPIRATORY_RATE: 'DENIED', BLOOD_PRESSURE: 'DENIED', BODY_TEMPERATURE: 'DENIED',
}

const upsert = (id: string, samples = 0): HcUpsert => ({
  id,
  lastModified: '2026-12-18T07:00:00Z',
  dataOrigin: 'com.example',
  start: '2026-12-18T06:00:00Z',
  end: '2026-12-18T06:01:00Z',
  startOffsetSec: 0,
  endOffsetSec: 0,
  value: 1,
  value2: null,
  subtype: null,
  location: null,
  title: null,
  samples: Array.from({ length: samples }, () => ({ t: '2026-12-18T06:00:00Z', bpm: 70 })),
  stages: null,
})

async function clearDb(): Promise<void> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB, 3)
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains('state')) request.result.createObjectStore('state')
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  await new Promise<void>((resolve) => {
    const tx = db.transaction('state', 'readwrite')
    tx.objectStore('state').clear()
    tx.oncomplete = () => resolve()
  })
  db.close()
}

interface Context {
  name: string
  locks: typeof import('../platform/healthSyncLock')
  sync: typeof import('./syncHealth')
  store: InstanceType<typeof import('./pendingStore')['IndexedDbPendingStore']>
}

/** A fresh module instance: one more context over the same origin's locks and database. */
async function context(name: string): Promise<Context> {
  vi.resetModules()
  const locks = await import('../platform/healthSyncLock')
  const sync = await import('./syncHealth')
  const pending = await import('./pendingStore')
  return { name, locks, sync, store: new pending.IndexedDbPendingStore('cross-user') }
}

interface Native {
  events: string[]
  commits: string[]
  committed: string
}

function depsFor(
  ctx: Context,
  opts: {
    native?: Native
    pages?: HcChangesPage[]
    readRange?: SyncDeps['readRange']
    postBatch?: SyncDeps['postBatch']
  },
): SyncDeps {
  let id = 0
  const pages = [...(opts.pages ?? [])]
  return {
    now: () => NOW,
    newId: () => `${ctx.name}-${++id}`,
    zone: () => 'Europe/Amsterdam',
    getStatus: async () => ({ availability: 'available', backgroundReadSupported: false }),
    getPermissions: async () => ALL,
    readChanges: async (_type: HcType, fromToken?: string) => {
      const native = opts.native
      if (native) {
        native.events.push(`${ctx.name}:read`)
        const token = fromToken ?? native.committed
        return {
          upserts: [],
          deletions: [],
          nextToken: `C${Number(token.slice(1)) + 1}`,
          hasMore: false,
          tokenExpired: false,
          backfillRequired: false,
        }
      }
      return pages.shift() ?? { upserts: [], deletions: [], nextToken: null, hasMore: false, tokenExpired: false, backfillRequired: false }
    },
    readRange: opts.readRange ?? (async () => ({ records: [], nextPageToken: null, done: true })),
    readDailyTotals: async () => [],
    commit: async (_type: HcType, token: string) => {
      if (opts.native) {
        opts.native.events.push(`${ctx.name}:commit`)
        opts.native.commits.push(token)
        opts.native.committed = token
      }
    },
    postBatch: opts.postBatch ?? (async () => 200),
    store: ctx.store,
  }
}

beforeEach(async () => {
  await clearDb()
})

describe('two contexts, one Web Lock per type', () => {
  it('context B cannot read or commit while context A holds the type, and waits its turn', async () => {
    const A = await context('A')
    const B = await context('B')
    let releaseA!: () => void
    const gate = new Promise<void>((resolve) => (releaseA = resolve))
    let started!: () => void
    const aStarted = new Promise<void>((resolve) => (started = resolve))

    const a = A.locks.withTypeLock('HEART_RATE', async () => {
      await gate
      return 'a'
    }, { onGranted: started })
    await aStarted
    expect(manager().isHeld(LOCK)).toBe(true)

    const bTask = vi.fn(async () => 'b')
    expect(await B.locks.withTypeLock('HEART_RATE', bTask, { timeoutMs: 100 })).toBe(A.locks.BUSY)
    expect(bTask).not.toHaveBeenCalled()

    releaseA()
    expect(await a).toBe('a')
    expect(await B.locks.withTypeLock('HEART_RATE', async () => 'b2')).toBe('b2')
  })

  it('after context A crashes (its lock released by the browser), context B replays A\'s owed batches without re-reading the page', async () => {
    const A = await context('A')
    const aPosts: { id: string; batchId: string }[] = []
    let rBStarted!: () => void
    const rBPosted = new Promise<void>((resolve) => (rBStarted = resolve))
    const hang = new Promise<number>(() => {})

    // A: a backfill whose first page has two requests. The second hangs mid-upload, then A dies.
    const aDeps = depsFor(A, {
      pages: [
        { upserts: [], deletions: [], nextToken: 'EXPIRED', hasMore: false, tokenExpired: true, backfillRequired: true },
        { upserts: [], deletions: [], nextToken: 'FRESH', hasMore: false, tokenExpired: false, backfillRequired: true },
      ],
      readRange: async () => ({ records: [upsert('rA', 15_000), upsert('rB', 15_000)], nextPageToken: 'P2', done: false }),
      postBatch: async (_type, body: BatchBody) => {
        aPosts.push({ id: body.upserts[0]!.id, batchId: body.batchId })
        if (body.upserts[0]!.id === 'rB') {
          rBStarted()
          return hang
        }
        return 200
      },
    })
    void A.sync.runHealthSyncPass(aDeps)
    await rBPosted
    // The browser releases the lock held by A's dead context.
    manager().forceRelease(LOCK)

    const B = await context('B')
    const bPosts: { id: string; batchId: string }[] = []
    const bReads: (string | undefined)[] = []
    const result = await B.sync.runHealthSyncPass(
      depsFor(B, {
        postBatch: async (_type, body: BatchBody) => {
          bPosts.push({ id: body.upserts[0]!.id, batchId: body.batchId })
          return 200
        },
        readRange: async (args) => {
          bReads.push(args.pageToken)
          return { records: [], nextPageToken: null, done: true }
        },
      }),
    )

    expect(result.types.HEART_RATE).toMatchObject({ status: 'synced' })
    // B continues from A's next page token; it does not re-read the first page.
    expect(bReads).toEqual(['P2'])
    // rB is replayed from A's stored owed batch: same batchId, so the same bytes.
    expect(bPosts.find((p) => p.id === 'rB')?.batchId).toBe(aPosts.find((p) => p.id === 'rB')!.batchId)
    // rA was accepted in A's pass and is not sent again.
    expect(bPosts.some((p) => p.id === 'rA')).toBe(false)
  })

  it('two contexts start the same type together: one holds at a time, and the cursor never regresses', async () => {
    const native: Native = { events: [], commits: [], committed: 'C0' }
    const A = await context('A')
    const B = await context('B')
    const perms = { ...ALL, HEART_RATE: 'GRANTED' } as HcPermissions

    const [ra, rb] = await Promise.all([
      A.sync.runHealthSyncPass({ ...depsFor(A, { native }), getPermissions: async () => perms }),
      B.sync.runHealthSyncPass({ ...depsFor(B, { native }), getPermissions: async () => perms }),
    ])

    expect(ra.types.HEART_RATE).toMatchObject({ status: 'synced' })
    expect(rb.types.HEART_RATE).toMatchObject({ status: 'synced' })
    const order = native.events.map((e) => e.split(':')[0])
    const first = order[0]
    const split = order.indexOf(first === 'A' ? 'B' : 'A')
    expect(order.slice(0, split).every((c) => c === first)).toBe(true)
    expect(order.slice(split).every((c) => c !== first)).toBe(true)
    expect(native.commits).toEqual(['C1', 'C2'])
    expect(native.committed).toBe('C2')
  })

  it('a single context keeps its in-context FIFO order', async () => {
    const A = await context('A')
    const order: string[] = []
    const first = A.locks.withTypeLock('HEART_RATE', async () => {
      order.push('first-start')
      await new Promise((resolve) => setTimeout(resolve, 50))
      order.push('first-end')
    })
    const second = A.locks.withTypeLock('HEART_RATE', async () => {
      order.push('second')
    })
    await Promise.all([first, second])
    expect(order).toEqual(['first-start', 'first-end', 'second'])
  })
})
