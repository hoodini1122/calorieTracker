import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { HcChangesPage, HcPermissions, HcRangePage, HcType, HcUpsert } from '../platform/healthConnect'
import type { BatchBody, SyncDeps } from './syncHealth'

/**
 * Two JavaScript contexts (two WebViews, two launcher instances, two tabs) stand in as two independent
 * module instances that share one IndexedDB database (fake-indexeddb), so the lease is the only thing
 * between them. Each context has its own in-context FIFO and its own module state, as in production.
 */

const DB = 'nutritrack-health-sync'
const LEASE = { leaseMs: 400, heartbeatMs: 100, pollMs: 25 }
const NOW = Date.parse('2026-12-18T12:00:00Z')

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
    const request = indexedDB.open(DB, 2)
    request.onupgradeneeded = () => {
      for (const name of ['state', 'leases']) if (!request.result.objectStoreNames.contains(name)) request.result.createObjectStore(name)
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  await Promise.all(
    ['state', 'leases'].map(
      (name) =>
        new Promise<void>((resolve) => {
          const tx = db.transaction(name, 'readwrite')
          tx.objectStore(name).clear()
          tx.oncomplete = () => resolve()
        }),
    ),
  )
  db.close()
}

interface Context {
  name: string
  locks: typeof import('../platform/healthSyncLock')
  durable: typeof import('../platform/healthDurableLock')
  lock: InstanceType<typeof import('../platform/healthDurableLock')['LeaseLock']>
  sync: typeof import('./syncHealth')
  store: InstanceType<typeof import('./pendingStore')['IndexedDbPendingStore']>
}

/** A fresh module instance with its own lease holder, sharing the database with the others. */
async function context(name: string): Promise<Context> {
  vi.resetModules()
  const durable = await import('../platform/healthDurableLock')
  const lock = new durable.LeaseLock(LEASE)
  durable.setDurableLock(lock)
  const locks = await import('../platform/healthSyncLock')
  const sync = await import('./syncHealth')
  const pending = await import('./pendingStore')
  return { name, locks, durable, lock, sync, store: new pending.IndexedDbPendingStore() }
}

interface Native {
  events: string[]
  commits: string[]
  committed: string
}

function depsFor(ctx: Context, opts: {
  native?: Native
  pages?: HcChangesPage[]
  rangePages?: HcRangePage[]
  postBatch?: SyncDeps['postBatch']
  readRange?: SyncDeps['readRange']
}): SyncDeps {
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
        const next = `C${Number(token.slice(1)) + 1}`
        return { upserts: [], deletions: [], nextToken: next, hasMore: false, tokenExpired: false, backfillRequired: false }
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

describe('cross-context lock', () => {
  it('context B cannot read or commit while context A holds the type, and waits out A\'s heartbeat', async () => {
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

    // Hold for longer than the lease: only the heartbeat keeps B out.
    await new Promise((resolve) => setTimeout(resolve, LEASE.leaseMs + 200))
    const bTask = vi.fn(async () => 'b')
    const b = await B.locks.withTypeLock('HEART_RATE', bTask, { timeoutMs: 600 })

    expect(b).toBe(A.locks.BUSY)
    expect(bTask).not.toHaveBeenCalled()
    releaseA()
    expect(await a).toBe('a')
    expect(await B.locks.withTypeLock('HEART_RATE', async () => 'b2')).toBe('b2')
  })

  it('after context A crashes (lease not released), context B acquires once the lease expires and resumes from A\'s owed state', async () => {
    const A = await context('A')
    const aPosts: { id: string; batchId: string }[] = []
    let rBHang!: () => void
    const rBStarted = new Promise<void>((resolve) => (rBHang = resolve))
    const hang = new Promise<number>(() => {})

    // A: a backfill whose first page holds two requests. The second hangs mid-upload, then A crashes.
    const aDeps = depsFor(A, {
      pages: [
        { upserts: [], deletions: [], nextToken: 'EXPIRED', hasMore: false, tokenExpired: true, backfillRequired: true },
        { upserts: [], deletions: [], nextToken: 'FRESH', hasMore: false, tokenExpired: false, backfillRequired: true },
      ],
      readRange: async () => ({ records: [upsert('rA', 15_000), upsert('rB', 15_000)], nextPageToken: 'P2', done: false }),
      postBatch: async (_type, body: BatchBody) => {
        aPosts.push({ id: body.upserts[0]!.id, batchId: body.batchId })
        if (body.upserts[0]!.id === 'rB') {
          rBHang()
          return hang
        }
        return 200
      },
    })
    void A.sync.runHealthSyncPass(aDeps)
    await rBStarted
    A.lock.crashForTests()

    // B: a fresh context. It waits for A's lease to expire, then resumes the backfill.
    const B = await context('B')
    const bPosts: { id: string; batchId: string }[] = []
    const bReads: (string | undefined)[] = []
    const bDeps = depsFor(B, {
      postBatch: async (_type, body: BatchBody) => {
        bPosts.push({ id: body.upserts[0]!.id, batchId: body.batchId })
        return 200
      },
      readRange: async (args) => {
        bReads.push(args.pageToken)
        return { records: [], nextPageToken: null, done: true }
      },
    })
    const started = Date.now()
    const result = await B.sync.runHealthSyncPass(bDeps)

    expect(result.types.HEART_RATE).toMatchObject({ status: 'synced' })
    // B takes over within the lease window (plus polling), long before the 60 s lock timeout.
    expect(Date.now() - started).toBeLessThan(LEASE.leaseMs * 5)
    // B resumes: it does not re-read the first page, only continues from its next token.
    expect(bReads).toEqual(['P2'])
    // rB is replayed from A's stored owed batch: same batchId, so the server sees the same bytes.
    const rbFirst = aPosts.find((p) => p.id === 'rB')!
    expect(bPosts.find((p) => p.id === 'rB')?.batchId).toBe(rbFirst.batchId)
    expect(aPosts.filter((p) => p.id === 'rA')).toHaveLength(1)
    expect(bPosts.some((p) => p.id === 'rA')).toBe(false)
  })

  it('two contexts start the same type at once: one holds at a time and the cursor never regresses', async () => {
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
    // No interleaving: one context's read and commit are contiguous.
    const order = native.events.map((e) => e.split(':')[0])
    const firstCtx = order[0]
    const split = order.indexOf(firstCtx === 'A' ? 'B' : 'A')
    expect(order.slice(0, split).every((c) => c === firstCtx)).toBe(true)
    expect(order.slice(split).every((c) => c !== firstCtx)).toBe(true)
    // Each run commits once; the second reads the first's commit and advances from it.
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

describe('lease policy', () => {
  it('a lease held by a live context is not stolen, and a crashed one is taken over after expiry', async () => {
    const A = await context('A')
    const B = await context('B')
    const holding = A.durable.durableLock().acquire('STEPS', { deadline: Date.now() + 1000 })
    expect(await holding).toBe('granted')
    expect(await B.durable.durableLock().acquire('STEPS', { deadline: Date.now() + 200 })).toBe('timeout')
    A.lock.crashForTests()
    expect(await B.lock.acquire('STEPS', { deadline: Date.now() + 2000 })).toBe('granted')
    await expect(A.lock.assertHeld('STEPS')).rejects.toThrow(/lost/)
  })
})
