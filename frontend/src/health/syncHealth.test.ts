import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { HcChangesPage, HcDailyTotal, HcPermissions, HcRangePage, HcStatus, HcType, HcUpsert } from '../platform/healthConnect'
import { withTypeLock } from '../platform/healthSyncLock'
import { MapBackedStore, StorageUnavailable, type PendingStore } from './pendingStore'
import {
  backfillFromMs,
  fillWindow,
  MIN_PASS_INTERVAL_MS,
  resetSyncThrottleForTests,
  runHealthSyncPass,
  splitBatch,
  syncHealthIfDue,
  trailingWindow,
  waitForInFlightPass,
  type BatchBody,
  type SyncDeps,
} from './syncHealth'

const DAY = 24 * 60 * 60 * 1000
const NOW = Date.parse('2026-12-18T12:00:00Z')
const TYPES: HcType[] = ['STEPS', 'DISTANCE', 'ACTIVE_CALORIES', 'EXERCISE_SESSION', 'SLEEP_SESSION', 'HEART_RATE', 'RESTING_HEART_RATE', 'HRV_RMSSD', 'OXYGEN_SATURATION', 'RESPIRATORY_RATE', 'BLOOD_PRESSURE', 'BODY_TEMPERATURE']

const allGranted = (): HcPermissions => Object.fromEntries(TYPES.map((t) => [t, 'GRANTED'])) as HcPermissions
/** Grants only the named types, so one test sees one type's traffic. */
const grantOnly = (...types: HcType[]): HcPermissions =>
  Object.fromEntries(TYPES.map((t) => [t, types.includes(t) ? 'GRANTED' : 'DENIED'])) as HcPermissions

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
  samples: Array.from({ length: samples }, (_, i) => ({ t: '2026-12-18T06:00:00Z', bpm: 60 + (i % 5) })),
  stages: null,
})

const page = (upserts: HcUpsert[], nextToken: string | null, hasMore: boolean): HcChangesPage => ({
  upserts,
  deletions: [],
  nextToken,
  hasMore,
  tokenExpired: false,
  backfillRequired: false,
})

const expiredPage = (token: string): HcChangesPage => ({
  upserts: [],
  deletions: [],
  nextToken: token,
  hasMore: false,
  tokenExpired: true,
  backfillRequired: true,
})

const rangePage = (records: HcUpsert[], nextPageToken: string | null): HcRangePage => ({
  records,
  nextPageToken,
  done: nextPageToken === null,
})

interface Harness {
  deps: SyncDeps
  bodies: { type: HcType; body: BatchBody; status: number }[]
  commits: { type: HcType; token: string }[]
  readRanges: { fromIso: string; toIso: string; pageToken?: string }[]
  readDailyTotals: ReturnType<typeof vi.fn>
  readChanges: ReturnType<typeof vi.fn>
  store: PendingStore
  setNow(ms: number): void
}

/**
 * Per-type page queues. A type with no queue returns an empty, terminal page (no commit). Pass the same
 * `backing` map to a new harness to simulate a restart over the same durable storage.
 */
function harness(opts: {
  pages?: Partial<Record<HcType, HcChangesPage[]>>
  rangePages?: HcRangePage[]
  status?: HcStatus['availability']
  permissions?: HcPermissions
  postStatus?: (type: HcType, body: BatchBody, attempt: number) => number
  postThrows?: (body: BatchBody) => boolean
  totals?: HcDailyTotal[]
  backing?: Map<string, string>
  store?: PendingStore
}): Harness {
  let now = NOW
  let id = 0
  const bodies: Harness['bodies'] = []
  const commits: Harness['commits'] = []
  const readRanges: Harness['readRanges'] = []
  const queues = new Map<HcType, HcChangesPage[]>(
    Object.entries(opts.pages ?? {}).map(([t, pages]) => [t as HcType, [...(pages ?? [])]]),
  )
  const rangeQueue = [...(opts.rangePages ?? [])]
  const readChanges = vi.fn(async (type: HcType, _from?: string) => queues.get(type)?.shift() ?? page([], null, false))
  const readDailyTotals = vi.fn(async (_type: HcType, _from: string, _to: string) => opts.totals ?? [])
  const store = opts.store ?? new MapBackedStore('sync-user', opts.backing)
  const attempts = new Map<string, number>()
  const deps: SyncDeps = {
    now: () => now,
    newId: () => `id-${++id}`,
    zone: () => 'Europe/Amsterdam',
    getStatus: async () => ({ availability: opts.status ?? 'available', backgroundReadSupported: false }),
    getPermissions: async () => opts.permissions ?? allGranted(),
    readChanges,
    readRange: async (args) => {
      readRanges.push({ fromIso: args.fromIso, toIso: args.toIso, pageToken: args.pageToken })
      return rangeQueue.shift() ?? rangePage([], null)
    },
    readDailyTotals,
    commit: async (type, token) => {
      commits.push({ type, token })
    },
    postBatch: async (type, body) => {
      if (opts.postThrows?.(body)) throw new TypeError('Failed to fetch')
      const key = `${type}:${body.batchId}`
      const attempt = (attempts.get(key) ?? 0) + 1
      attempts.set(key, attempt)
      const status = opts.postStatus ? opts.postStatus(type, body, attempt) : 200
      bodies.push({ type, body, status })
      return status
    },
    store,
  }
  return {
    deps,
    bodies,
    commits,
    readRanges,
    readDailyTotals,
    readChanges,
    store,
    setNow: (ms) => {
      now = ms
    },
  }
}

beforeEach(() => {
  resetSyncThrottleForTests()
})

describe('commit rule (R4)', () => {
  it.each([
    ['500', 500],
    ['400', 400],
  ])('does not commit the token after a %s', async (_name, status) => {
    const h = harness({
      permissions: grantOnly('HEART_RATE'),
      pages: { HEART_RATE: [page([upsert('a')], 'T1', false)] },
      postStatus: () => status,
    })

    const result = await runHealthSyncPass(h.deps)

    expect(result.types.HEART_RATE).toMatchObject({ status: 'failed' })
    expect(h.commits).toEqual([])
  })

  it('does not commit after a network error, and keeps the batch owed in durable state', async () => {
    const h = harness({
      permissions: grantOnly('HEART_RATE'),
      pages: { HEART_RATE: [page([upsert('a')], 'T1', false)] },
      postThrows: () => true,
    })

    const result = await runHealthSyncPass(h.deps)

    expect(result.types.HEART_RATE).toMatchObject({ status: 'failed', reason: 'network' })
    expect(h.commits).toEqual([])
    expect((await h.store.load('HEART_RATE'))?.batches.length).toBeGreaterThan(0)
  })

  it('commits the final token after a 200', async () => {
    const h = harness({ permissions: grantOnly('HEART_RATE'), pages: { HEART_RATE: [page([upsert('a')], 'T1', false)] } })

    const result = await runHealthSyncPass(h.deps)

    expect(result.types.HEART_RATE).toMatchObject({ status: 'synced' })
    expect(h.commits).toEqual([{ type: 'HEART_RATE', token: 'T1' }])
  })
})

describe('paging', () => {
  it('loops while hasMore and commits once, with the last token, after every page', async () => {
    const h = harness({
      permissions: grantOnly('HEART_RATE'),
      pages: { HEART_RATE: [page([upsert('a')], 'T1', true), page([upsert('b')], 'T2', true), page([upsert('c')], 'T3', false)] },
    })

    const result = await runHealthSyncPass(h.deps)

    expect(result.types.HEART_RATE).toMatchObject({ status: 'synced', records: 3 })
    expect(h.readChanges.mock.calls.map((c) => c[1])).toEqual([undefined, 'T1', 'T2'])
    expect(h.commits).toEqual([{ type: 'HEART_RATE', token: 'T3' }])
  })
})

describe('413 handling (R3)', () => {
  it('splits the batch and resends it, dropping no record', async () => {
    const h = harness({
      permissions: grantOnly('HEART_RATE'),
      pages: { HEART_RATE: [page(['a', 'b', 'c', 'd'].map((id) => upsert(id, 2)), 'T1', false)] },
      postStatus: (_type, body) => (body.upserts.length > 2 ? 413 : 200),
    })

    const result = await runHealthSyncPass(h.deps)

    expect(result.types.HEART_RATE).toMatchObject({ status: 'synced', records: 4 })
    const accepted = h.bodies.filter((b) => b.status === 200).flatMap((b) => b.body.upserts.map((u) => u.id))
    expect(accepted.sort()).toEqual(['a', 'b', 'c', 'd'])
    expect(h.commits).toEqual([{ type: 'HEART_RATE', token: 'T1' }])
  })

  it('a single record that is still 413 cannot be split and is not dropped', () => {
    expect(splitBatch({ batchId: 'x', upserts: [upsert('solo')], deletions: [] }, () => 'y')).toBeNull()
  })
})

describe('the first aggregate and the stamp (R1, R2)', () => {
  it('a retried batch keeps its original totalsReadAt and batchId', async () => {
    const h = harness({
      permissions: grantOnly('STEPS'),
      totals: [{ date: '2026-12-18', value: 8000 }],
      postStatus: (_t, body, attempt) => (body.dailyTotals && attempt === 1 ? 500 : 200),
    })

    const first = await runHealthSyncPass(h.deps)
    expect(first.types.STEPS).toMatchObject({ status: 'failed' })

    h.setNow(NOW + 60 * 60 * 1000)
    const second = await runHealthSyncPass(h.deps)
    expect(second.types.STEPS).toMatchObject({ status: 'synced' })

    const totalsBodies = h.bodies.filter((b) => b.body.dailyTotals)
    expect(totalsBodies).toHaveLength(2)
    expect(totalsBodies[1]!.body.totalsReadAt).toBe(totalsBodies[0]!.body.totalsReadAt)
    expect(totalsBodies[1]!.body.batchId).toBe(totalsBodies[0]!.body.batchId)
    expect(totalsBodies[0]!.body.totalsReadAt).toBe(new Date(NOW).toISOString())
    expect(h.readDailyTotals).toHaveBeenCalledTimes(1)
  })

  it('sends the 30-day trailing window every pass, with null for days without data', async () => {
    const h = harness({ permissions: grantOnly('STEPS'), totals: [{ date: '2026-12-18', value: 8000 }] })

    await runHealthSyncPass(h.deps)
    h.setNow(NOW + 60 * 60 * 1000)
    await runHealthSyncPass(h.deps)

    const sent = h.bodies.filter((b) => b.body.dailyTotals).map((b) => b.body.dailyTotals!)
    expect(sent).toHaveLength(2)
    for (const entries of sent) {
      expect(entries).toHaveLength(30)
      expect(entries.at(-1)).toEqual({ date: '2026-12-18', value: 8000 })
      expect(entries.slice(0, 29).every((e) => e.value === null)).toBe(true)
    }
  })

  it('the window is the last 30 local dates, and fills missing dates with null', () => {
    const window = trailingWindow(NOW)
    expect(window.dates).toHaveLength(30)
    expect(window.to).toBe('2026-12-18')
    expect(fillWindow(window.dates, [{ date: '2026-12-15', value: 0 }]).find((e) => e.date === '2026-12-15')?.value).toBe(0)
    expect(fillWindow(window.dates, []).every((e) => e.value === null)).toBe(true)
  })
})

describe('token expiry and backfill (R4, window at grant)', () => {
  it('tokenExpired re-reads from max(lastSuccess - 24h, now - 30d) with a fresh token', async () => {
    const h = harness({ permissions: grantOnly('HEART_RATE'), pages: { HEART_RATE: [expiredPage('FRESH'), expiredPage('FRESH')] } })
    await h.store.setLastSuccessAt('HEART_RATE', NOW - 2 * DAY)

    const result = await runHealthSyncPass(h.deps)

    expect(result.types.HEART_RATE).toMatchObject({ status: 'synced' })
    expect(h.readRanges[0]!.fromIso).toBe(new Date(NOW - 3 * DAY).toISOString())
    expect(h.commits).toEqual([{ type: 'HEART_RATE', token: 'FRESH' }])
  })

  it('with no prior success the backfill starts 30 days back', () => {
    expect(backfillFromMs(NOW, null)).toBe(NOW - 30 * DAY)
    expect(backfillFromMs(NOW, null, NOW - 2 * DAY)).toBe(NOW - 2 * DAY)
    expect(backfillFromMs(NOW, NOW - 10 * DAY, NOW - 2 * DAY)).toBe(NOW - 2 * DAY)
    expect(backfillFromMs(NOW, NOW - DAY, NOW - 40 * DAY)).toBe(NOW - 2 * DAY)
    expect(backfillFromMs(NOW, NOW - DAY)).toBe(NOW - 2 * DAY)
    expect(backfillFromMs(NOW, NOW - 100 * DAY)).toBe(NOW - 30 * DAY)
  })
})

describe('durable backfill: partial page failure and restart (R7)', () => {
  /** Page 1 holds two requests (15000 samples each cannot share a 20000-sample request). */
  const bigA = upsert('rA', 15_000)
  const bigB = upsert('rB', 15_000)

  it('a second request that fails resumes from the persisted state, without resending the accepted one', async () => {
    const backing = new Map<string, string>()
    const first = harness({
      permissions: grantOnly('HEART_RATE'),
      pages: { HEART_RATE: [expiredPage('FRESH'), expiredPage('FRESH')] },
      rangePages: [rangePage([bigA, bigB], 'P2')],
      postStatus: (_t, body) => (body.upserts[0]?.id === 'rB' ? 500 : 200),
      backing,
    })

    const failed = await runHealthSyncPass(first.deps)
    expect(failed.types.HEART_RATE).toMatchObject({ status: 'failed', reason: 'server' })
    expect(first.commits).toEqual([])
    expect(first.readRanges).toHaveLength(1)

    // Restart: a new harness over the same durable backing. The owed request must come from storage.
    const second = harness({
      permissions: grantOnly('HEART_RATE'),
      rangePages: [rangePage([], null)],
      postStatus: () => 200,
      backing,
    })
    const resumed = await runHealthSyncPass(second.deps)

    expect(resumed.types.HEART_RATE).toMatchObject({ status: 'synced' })
    // The first page is not read again: the second pass continues from the next page token.
    expect(second.readRanges.map((r) => r.pageToken)).toEqual(['P2'])
    // rA was accepted once, in the first pass, and is never sent again.
    const sentA = [...first.bodies, ...second.bodies].filter((b) => b.body.upserts.some((u) => u.id === 'rA') && b.status === 200)
    expect(sentA).toHaveLength(1)
    // rB was accepted exactly once, after the restart.
    const acceptedB = [...first.bodies, ...second.bodies].filter((b) => b.body.upserts.some((u) => u.id === 'rB') && b.status === 200)
    expect(acceptedB).toHaveLength(1)
    // The cursor advances only now, to the token that was fixed when the backfill started.
    expect(second.commits).toEqual([{ type: 'HEART_RATE', token: 'FRESH' }])
  })

  it('a restart between the accepted request and the failed one replays the stored batch, not a recomputed one', async () => {
    const backing = new Map<string, string>()
    const first = harness({
      permissions: grantOnly('HEART_RATE'),
      pages: { HEART_RATE: [expiredPage('FRESH'), expiredPage('FRESH')] },
      rangePages: [rangePage([bigA, bigB], null)],
      postThrows: (body) => body.upserts[0]?.id === 'rB',
      backing,
    })
    await runHealthSyncPass(first.deps)

    // The owed batch is in durable storage, with the batchId it was first attempted under.
    const stored = await first.store.load('HEART_RATE')
    const owed = stored?.backfill?.owed ?? []
    expect(owed).toHaveLength(1)
    expect(owed[0]!.upserts[0]!.id).toBe('rB')
    const storedBatchId = owed[0]!.batchId

    const second = harness({ permissions: grantOnly('HEART_RATE'), rangePages: [], postStatus: () => 200, backing })
    await runHealthSyncPass(second.deps)

    const replay = second.bodies.find((b) => b.body.upserts[0]?.id === 'rB')
    expect(replay?.body.batchId).toBe(storedBatchId)
    expect(second.readRanges).toHaveLength(0) // the page is not re-read; its owed batch is replayed
  })

  it('a backfill is never overtaken by an incremental commit (the older token cannot land after a newer one)', async () => {
    const backing = new Map<string, string>()
    const first = harness({
      permissions: grantOnly('HEART_RATE'),
      pages: { HEART_RATE: [expiredPage('FRESH'), expiredPage('FRESH')] },
      rangePages: [rangePage([bigA], null)],
      postStatus: () => 500,
      backing,
    })
    await runHealthSyncPass(first.deps)

    // The next pass finds the backfill pending: it resumes the backfill, not an incremental read.
    const second = harness({
      permissions: grantOnly('HEART_RATE'),
      pages: { HEART_RATE: [page([upsert('new')], 'NEWER', false)] },
      postStatus: () => 200,
      backing,
    })
    await runHealthSyncPass(second.deps)
    // The pending backfill resumes first: no incremental read happens in that pass.
    expect(second.readChanges).not.toHaveBeenCalled()
    expect(second.commits.map((c) => c.token)).toEqual(['FRESH'])
  })
})

describe('storage failure (R7)', () => {
  it('an unavailable store fails the type explicitly: nothing is uploaded and nothing is committed', async () => {
    const broken: PendingStore = {
      clearNamespace: async () => {},
      load: async () => null,
      save: async () => {
        throw new StorageUnavailable('quota')
      },
      clear: async () => {},
      lastSuccessAt: async () => null,
      setLastSuccessAt: async () => {},
      clearLastSuccess: async () => {},
      erasedAt: async () => null,
      setErasedAt: async () => {},
      uploaded: async () => ({}),
      saveUploaded: async () => {},
      deferred: async () => [],
      saveDeferred: async () => {},
    }
    const h = harness({ permissions: grantOnly('HEART_RATE'), pages: { HEART_RATE: [page([upsert('a')], 'T1', false)] }, store: broken })

    const result = await runHealthSyncPass(h.deps)

    expect(result.types.HEART_RATE).toMatchObject({ status: 'failed', reason: 'storage' })
    expect(h.bodies).toEqual([])
    expect(h.commits).toEqual([])
  })
})

describe('busy, partial failure and permissions (R5, R6, R8)', () => {
  it('a busy type ends for this pass: no read, no commit, no spin', async () => {
    const h = harness({ permissions: grantOnly('HEART_RATE'), pages: { HEART_RATE: [page([upsert('a')], 'T1', false)] } })
    h.deps.lockTimeoutMs = 5
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    const holder = withTypeLock('HEART_RATE', async () => {
      await gate
    })
    try {
      const result = await runHealthSyncPass(h.deps)

      expect(result.types.HEART_RATE).toEqual({ status: 'busy' })
      expect(h.readChanges).not.toHaveBeenCalled()
      expect(h.commits).toEqual([])
    } finally {
      release()
      await holder
    }
  })

  it('one failing type does not block another; the pass reports both', async () => {
    const h = harness({
      permissions: grantOnly('STEPS', 'HEART_RATE'),
      pages: { STEPS: [page([upsert('s')], 'S1', false)], HEART_RATE: [page([upsert('h')], 'H1', false)] },
      postStatus: (type) => (type === 'STEPS' ? 500 : 200),
    })

    const result = await runHealthSyncPass(h.deps)

    expect(result.types.STEPS).toMatchObject({ status: 'failed', reason: 'server' })
    expect(result.types.HEART_RATE).toMatchObject({ status: 'synced' })
    expect(h.commits).toEqual([{ type: 'HEART_RATE', token: 'H1' }])
  })

  it('only granted types are read; a denied type is reported once and never read', async () => {
    const h = harness({ permissions: grantOnly('STEPS') })

    const result = await runHealthSyncPass(h.deps)

    expect(result.types.DISTANCE).toEqual({ status: 'denied' })
    expect(h.readChanges.mock.calls.some((c) => c[0] === 'DISTANCE')).toBe(false)
    expect(h.readDailyTotals.mock.calls.some((c) => c[0] === 'DISTANCE')).toBe(false)
  })

  it.each([['not_native'], ['unsupported'], ['install_required'], ['update_required']] as const)(
    'availability %s reads nothing and reports the state',
    async (availability) => {
      const h = harness({ status: availability })

      const result = await runHealthSyncPass(h.deps)

      expect(result.availability).toBe(availability)
      expect(result.types).toEqual({})
      expect(h.readChanges).not.toHaveBeenCalled()
    },
  )
})

describe('batch caps (R3)', () => {
  it('no batch exceeds 1000 items or 20,000 samples, including a page that would', async () => {
    const records = Array.from({ length: 2500 }, (_, i) => upsert(`r${i}`, 12))
    const h = harness({ permissions: grantOnly('HEART_RATE'), pages: { HEART_RATE: [page(records, 'T1', false)] } })

    const result = await runHealthSyncPass(h.deps)

    expect(result.types.HEART_RATE).toMatchObject({ status: 'synced', records: 2500 })
    expect(h.bodies.length).toBeGreaterThan(1)
    for (const { body } of h.bodies) {
      expect(body.upserts.length + body.deletions.length).toBeLessThanOrEqual(1000)
      const samples = body.upserts.reduce((sum, u) => sum + (u.samples?.length ?? 0), 0)
      expect(samples).toBeLessThanOrEqual(20_000)
    }
    expect(h.bodies.flatMap((b) => b.body.upserts.map((u) => u.id))).toHaveLength(2500)
  })
})

describe('pass throttle', () => {
  it('MIN_PASS_INTERVAL_MS is 30 seconds', () => {
    expect(MIN_PASS_INTERVAL_MS).toBe(30_000)
  })

  it('a second request within 30 seconds is throttled, after 30 seconds it runs, and a forced one is not throttled', async () => {
    const h = harness({ permissions: grantOnly() })
    await syncHealthIfDue(h.deps)
    expect(syncHealthIfDue(h.deps)).toBeNull()

    h.setNow(NOW + MIN_PASS_INTERVAL_MS - 1)
    expect(syncHealthIfDue(h.deps)).toBeNull()

    expect(syncHealthIfDue(h.deps, { force: true })).not.toBeNull()

    h.setNow(NOW + MIN_PASS_INTERVAL_MS - 1 + MIN_PASS_INTERVAL_MS)
    await waitForInFlightPass()
    expect(syncHealthIfDue(h.deps)).not.toBeNull()
  })
})

describe('no Web Locks: fail closed', () => {
  it('with navigator.locks absent the pass ends runtime_unsupported and sends, reads and commits nothing', async () => {
    const saved = (navigator as Navigator & { locks?: unknown }).locks
    Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true })
    try {
      const h = harness({ permissions: grantOnly('HEART_RATE'), pages: { HEART_RATE: [page([upsert('a')], 'T1', false)] } })

      const result = await runHealthSyncPass(h.deps)

      expect(result.runtime).toBe('runtime_unsupported')
      expect(result.types).toEqual({})
      expect(h.readChanges).not.toHaveBeenCalled()
      expect(h.bodies).toEqual([])
      expect(h.commits).toEqual([])
    } finally {
      Object.defineProperty(navigator, 'locks', { value: saved, configurable: true })
    }
  })
})

describe('erase: suppression of erased days and the fence (R9)', () => {
  // NOW is 2026-12-18 (local), the same convention as the other tests in this file.
  it('after an erase, the next pass sends no daily totals for dates on or before the erase date', async () => {
    const h = harness({ permissions: grantOnly('STEPS'), totals: [{ date: '2026-12-18', value: 8000 }] })
    await h.store.setErasedAt(NOW)

    const result = await runHealthSyncPass(h.deps)

    expect(result.types.STEPS).toMatchObject({ status: 'synced', dailyTotalDays: 0 })
    expect(h.readDailyTotals).not.toHaveBeenCalled()
    expect(h.bodies.filter((b) => b.body.dailyTotals)).toHaveLength(0)
  })

  it('a date after the erase is still sent', async () => {
    const h = harness({ permissions: grantOnly('STEPS'), totals: [{ date: '2026-12-19', value: 5000 }] })
    await h.store.setErasedAt(NOW)
    h.setNow(NOW + DAY)

    await runHealthSyncPass(h.deps)

    const sent = h.bodies.filter((b) => b.body.dailyTotals).map((b) => b.body.dailyTotals)
    expect(sent).toEqual([[{ date: '2026-12-19', value: 5000 }]])
  })

  it('the erase date stays suppressed while it is inside the 30-day window', async () => {
    const h = harness({ permissions: grantOnly('STEPS'), totals: [{ date: '2027-01-16', value: 1234 }] })
    await h.store.setErasedAt(NOW)
    h.setNow(NOW + 29 * DAY)

    await runHealthSyncPass(h.deps)

    const sent = h.bodies.filter((b) => b.body.dailyTotals).map((b) => b.body.dailyTotals!)
    expect(sent[0]).toHaveLength(29)
    expect(sent[0]![0]!.date).toBe('2026-12-19')
  })

  it('the suppression ends on its own once the window has moved past the erase date', async () => {
    const h = harness({ permissions: grantOnly('STEPS'), totals: [{ date: '2027-01-17', value: 1234 }] })
    await h.store.setErasedAt(NOW)
    h.setNow(NOW + 30 * DAY)

    await runHealthSyncPass(h.deps)

    const sent = h.bodies.filter((b) => b.body.dailyTotals).map((b) => b.body.dailyTotals!)
    expect(sent).toHaveLength(1)
    expect(sent[0]).toHaveLength(30)
    expect(sent[0]![0]!.date).toBe('2026-12-19')
    expect(sent[0]!.at(-1)).toEqual({ date: '2027-01-17', value: 1234 })
  })

  it('an erase during a pass aborts it, waits for it to settle, and clears owed state: no commit, nothing written after', async () => {
    const controller = new AbortController()
    const h = harness({
      permissions: grantOnly('STEPS'),
      totals: [{ date: '2026-12-18', value: 8000 }],
      pages: { STEPS: [page([upsert('a')], 'T1', false)] },
    })
    h.deps.signal = controller.signal
    const send = h.deps.postBatch
    let erase: Promise<void> | null = null
    const erasePass = async () => {
      controller.abort()
      await waitForInFlightPass()
      await h.store.clear('STEPS')
    }
    h.deps.postBatch = async (type, body) => {
      const status = await send(type, body)
      // The erase starts mid-pass, on the first accepted batch of the pass.
      if (!erase) erase = erasePass()
      return status
    }

    const pass = syncHealthIfDue(h.deps, { force: true })!
    const result = await pass
    await erase

    expect(result.types.STEPS).toEqual({ status: 'cancelled' })
    expect(h.commits).toEqual([])
    expect(await h.store.load('STEPS')).toBeNull()
    expect(await h.store.lastSuccessAt('STEPS')).toBeNull()
    expect(h.readChanges).not.toHaveBeenCalled()
  })
})

describe('erase floor: a backfill never re-reads what was erased (R9)', () => {
  const at = (ms: number) => new Date(ms).toISOString()
  const dated = (id: string, startMs: number): HcUpsert => ({
    ...upsert(id),
    start: at(startMs),
    end: at(startMs + 60_000),
    lastModified: at(startMs),
  })
  const ALL = [dated('pre', NOW - 5 * DAY), dated('post', NOW - DAY)]
  /** A Health Connect stand-in that honours the window: a record is returned only if it starts inside it. */
  function windowed(h: Harness): { fromIso: string[] } {
    const calls = { fromIso: [] as string[] }
    h.deps.readRange = async ({ fromIso, toIso }) => {
      calls.fromIso.push(fromIso)
      return {
        records: ALL.filter((r) => Date.parse(r.start) >= Date.parse(fromIso) && Date.parse(r.start) <= Date.parse(toIso)),
        nextPageToken: null,
        done: true,
      }
    }
    return calls
  }
  const sentIds = (h: Harness) => h.bodies.flatMap((b) => b.body.upserts.map((u) => u.id))
  // The token is unusable: the first read asks for a backfill, and the backfill's fresh token follows.
  const expiredThenFresh = () => [expiredPage('EXP'), expiredPage('FRESH')]

  it('after an erase, a backfill does not re-send a record dated before the erase, and sends one dated after', async () => {
    const h = harness({ permissions: grantOnly('HEART_RATE'), pages: { HEART_RATE: expiredThenFresh() } })
    const calls = windowed(h)
    await h.store.setErasedAt(NOW - 2 * DAY)

    await runHealthSyncPass(h.deps)

    expect(calls.fromIso).toEqual([at(NOW - 2 * DAY)])
    expect(sentIds(h)).toEqual(['post'])
  })

  it('the floor survives a restart: a new process over the same durable store still does not re-send the erased record', async () => {
    const backing = new Map<string, string>()
    const before = harness({ permissions: grantOnly('HEART_RATE'), backing })
    await before.store.setErasedAt(NOW - 2 * DAY)

    const after = harness({ permissions: grantOnly('HEART_RATE'), pages: { HEART_RATE: expiredThenFresh() }, backing })
    windowed(after)
    await runHealthSyncPass(after.deps)

    expect(sentIds(after)).toEqual(['post'])
  })
})

describe('resync sweep (R9): removes only what this app uploaded and Health Connect no longer reports', () => {
  const at = (ms: number) => new Date(ms).toISOString()
  const rec = (id: string, startMs: number, lastModified: string = at(startMs)): HcUpsert => ({
    ...upsert(id),
    start: at(startMs),
    end: at(startMs + 60_000),
    lastModified,
  })
  const expiredThenFresh = () => [expiredPage('EXP'), expiredPage('FRESH')]
  const bodiesOf = (h: Harness) => h.bodies.map((b) => b.body)
  const sweeps = (h: Harness) => h.bodies.filter((b) => b.body.staleIds !== undefined)

  /** A Health Connect stand-in: the window returns the reported records that start inside it. */
  function reportsOnly(h: Harness, reported: HcUpsert[]) {
    h.deps.readRange = async ({ fromIso, toIso }) => ({
      records: reported.filter((r) => Date.parse(r.start) >= Date.parse(fromIso) && Date.parse(r.start) <= Date.parse(toIso)),
      nextPageToken: null,
      done: true,
    })
  }

  it('a record this app uploaded that the window no longer reports is removed, after the pages and before the commit', async () => {
    const L0 = at(NOW - 5 * DAY)
    const h = harness({ permissions: grantOnly('HEART_RATE'), pages: { HEART_RATE: expiredThenFresh() } })
    reportsOnly(h, [rec('kept', NOW - DAY)])
    await h.store.saveUploaded('HEART_RATE', {
      gone: { lastModified: L0, start: at(NOW - 5 * DAY) },
      kept: { lastModified: at(NOW - DAY), start: at(NOW - DAY) },
    })

    const result = await runHealthSyncPass(h.deps)

    const bodies = bodiesOf(h)
    const sweepAt = bodies.findIndex((b) => b.staleIds !== undefined)
    expect(bodies[sweepAt]!.staleIds).toEqual([{ id: 'gone', lastModified: L0 }])
    expect(bodies.slice(0, sweepAt).some((b) => b.upserts.some((u) => u.id === 'kept'))).toBe(true)
    expect(h.commits).toEqual([{ type: 'HEART_RATE', token: 'FRESH' }])
    expect(result.types.HEART_RATE).toMatchObject({ status: 'synced', swept: 1, sweepDeferred: 0 })
    expect(Object.keys(await h.store.uploaded('HEART_RATE'))).toEqual(['kept'])
  })

  it('an uploaded record outside the window is untouched, even when the window does not report it', async () => {
    const h = harness({ permissions: grantOnly('HEART_RATE'), pages: { HEART_RATE: expiredThenFresh() } })
    reportsOnly(h, [])
    await h.store.setLastSuccessAt('HEART_RATE', NOW - DAY) // the window starts two days back
    await h.store.saveUploaded('HEART_RATE', { older: { lastModified: at(NOW - 10 * DAY), start: at(NOW - 10 * DAY) } })

    const result = await runHealthSyncPass(h.deps)

    expect(sweeps(h)).toHaveLength(0)
    expect(result.types.HEART_RATE).toMatchObject({ status: 'synced', swept: 0 })
    expect(Object.keys(await h.store.uploaded('HEART_RATE'))).toEqual(['older'])
  })

  it('a resync that fails after page one removes nothing and commits nothing; the next run completes it', async () => {
    const L0 = at(NOW - 5 * DAY)
    const h = harness({ permissions: grantOnly('HEART_RATE'), pages: { HEART_RATE: expiredThenFresh() } })
    let calls = 0
    h.deps.readRange = async () => {
      calls += 1
      if (calls === 1) return { records: [rec('kept', NOW - DAY)], nextPageToken: 'p2', done: false }
      if (calls === 2) throw new Error('network')
      return { records: [rec('kept', NOW - DAY)], nextPageToken: null, done: true }
    }
    await h.store.saveUploaded('HEART_RATE', { gone: { lastModified: L0, start: at(NOW - 5 * DAY) } })

    const first = await runHealthSyncPass(h.deps)
    expect(first.types.HEART_RATE).toMatchObject({ status: 'failed' })
    expect(sweeps(h)).toHaveLength(0)
    expect(h.commits).toEqual([])
    expect(Object.keys(await h.store.uploaded('HEART_RATE'))).toContain('gone')

    h.setNow(NOW + 60 * 60 * 1000)
    const second = await runHealthSyncPass(h.deps)
    expect(second.types.HEART_RATE).toMatchObject({ status: 'synced', swept: 1 })
    expect(sweeps(h).map((b) => b.body.staleIds)).toEqual([[{ id: 'gone', lastModified: L0 }]])
    expect(h.commits).toEqual([{ type: 'HEART_RATE', token: 'FRESH' }])
  })

  it('a sweep batch the server refuses commits nothing and leaves the record in place', async () => {
    const h = harness({
      permissions: grantOnly('HEART_RATE'),
      pages: { HEART_RATE: expiredThenFresh() },
      postStatus: (_t, body) => (body.staleIds ? 500 : 200),
    })
    reportsOnly(h, [rec('kept', NOW - DAY)])
    await h.store.saveUploaded('HEART_RATE', { gone: { lastModified: at(NOW - 5 * DAY), start: at(NOW - 5 * DAY) } })

    const result = await runHealthSyncPass(h.deps)

    expect(result.types.HEART_RATE).toMatchObject({ status: 'failed' })
    expect(h.commits).toEqual([])
    expect(Object.keys(await h.store.uploaded('HEART_RATE'))).toContain('gone')
  })

  it('caps one sweep at 1000 claims; the rest are kept and reported as deferred', async () => {
    const h = harness({ permissions: grantOnly('HEART_RATE'), pages: { HEART_RATE: expiredThenFresh() } })
    reportsOnly(h, [])
    const map: Record<string, { lastModified: string; start: string }> = {}
    for (let i = 0; i < 1200; i++) {
      const start = at(NOW - DAY - i * 1000)
      map[`r${i}`] = { lastModified: start, start }
    }
    await h.store.saveUploaded('HEART_RATE', map)

    const result = await runHealthSyncPass(h.deps)

    expect(result.types.HEART_RATE).toMatchObject({ status: 'synced', swept: 1000, sweepDeferred: 200 })
    expect(sweeps(h)[0]!.body.staleIds).toHaveLength(1000)
    // The 200 deferred claims leave the uploaded map for the durable queue, which later passes drain.
    expect(await h.store.deferred('HEART_RATE')).toHaveLength(200)
    expect(Object.keys(await h.store.uploaded('HEART_RATE'))).toHaveLength(0)
  })

  it('entries older than the window are pruned on the pass, and the count is reported', async () => {
    const h = harness({ permissions: grantOnly('HEART_RATE'), pages: { HEART_RATE: [page([], null, false)] } })
    await h.store.saveUploaded('HEART_RATE', { ancient: { lastModified: at(NOW - 40 * DAY), start: at(NOW - 40 * DAY) } })

    const result = await runHealthSyncPass(h.deps)

    expect(result.types.HEART_RATE).toMatchObject({ status: 'synced', pruned: 1 })
    expect(await h.store.uploaded('HEART_RATE')).toEqual({})
  })

  it('an accepted deletion drops the record from the uploaded map, so it is never swept as ours', async () => {
    const h = harness({
      permissions: grantOnly('HEART_RATE'),
      pages: { HEART_RATE: [{ upserts: [], deletions: ['gone'], nextToken: 'T1', hasMore: false, tokenExpired: false, backfillRequired: false }] },
    })
    await h.store.saveUploaded('HEART_RATE', { gone: { lastModified: at(NOW - DAY), start: at(NOW - DAY) } })

    await runHealthSyncPass(h.deps)

    expect(await h.store.uploaded('HEART_RATE')).toEqual({})
  })
})

describe('uploaded-record soft cap', () => {
  it('over the cap, the pass logs only the count and drops no in-window entry', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const h = harness({ permissions: grantOnly('HEART_RATE'), pages: { HEART_RATE: [page([], null, false)] } })
    h.deps.uploadedSoftCap = 5
    const map: Record<string, { lastModified: string; start: string }> = {}
    for (let i = 0; i < 8; i++) {
      const start = new Date(NOW - DAY - i * 1000).toISOString()
      map[`secret-${i}`] = { lastModified: start, start }
    }
    await h.store.saveUploaded('HEART_RATE', map)

    const result = await runHealthSyncPass(h.deps)

    expect(result.types.HEART_RATE).toMatchObject({ status: 'synced', pruned: 0, uploadedCount: 8 })
    expect(Object.keys(await h.store.uploaded('HEART_RATE'))).toHaveLength(8)
    expect(warn).toHaveBeenCalledTimes(1)
    const logged = String(warn.mock.calls[0]![0])
    expect(logged).toContain('8')
    expect(logged).toContain('5')
    expect(logged).not.toContain('secret-')
    warn.mockRestore()
  })
})

describe('deferred removals queue: the sweep never strands a claim', () => {
  const at = (ms: number) => new Date(ms).toISOString()
  const rec = (id: string, startMs: number, lastModified: string): HcUpsert => ({
    ...upsert(id),
    start: at(startMs),
    end: at(startMs + 60_000),
    lastModified,
  })
  const expiredThenFresh = () => [expiredPage('EXP'), expiredPage('FRESH')]
  const sweptIds = (h: Harness) => h.bodies.flatMap((b) => (b.body.staleIds ?? []).map((c) => c.id))
  function reportNothing(h: Harness) {
    h.deps.readRange = async () => ({ records: [], nextPageToken: null, done: true })
  }
  /** 'n' in-window uploaded records that Health Connect no longer reports. */
  function inWindowUploads(n: number) {
    const map: Record<string, { lastModified: string; start: string }> = {}
    for (let i = 0; i < n; i++) {
      const start = at(NOW - DAY - i * 1000)
      map[`r${i}`] = { lastModified: start, start }
    }
    return map
  }

  it('1,200 claims across two passes: every row is swept, and the queue and the map end empty', async () => {
    const h = harness({ permissions: grantOnly('HEART_RATE'), pages: { HEART_RATE: expiredThenFresh() } })
    reportNothing(h)
    await h.store.saveUploaded('HEART_RATE', inWindowUploads(1200))

    const first = await runHealthSyncPass(h.deps)
    expect(first.types.HEART_RATE).toMatchObject({ status: 'synced', swept: 1000 })
    expect(await h.store.deferred('HEART_RATE')).toHaveLength(200)

    h.setNow(NOW + 60 * 60 * 1000)
    const second = await runHealthSyncPass(h.deps)
    expect(second.types.HEART_RATE).toMatchObject({ status: 'synced', deferredSwept: 200, deferredPending: 0 })

    expect(new Set(sweptIds(h)).size).toBe(1200)
    expect(await h.store.deferred('HEART_RATE')).toEqual([])
    expect(await h.store.uploaded('HEART_RATE')).toEqual({})
  })

  it('a queued claim survives a restart and is drained by the next process over the same durable store', async () => {
    const backing = new Map<string, string>()
    const first = harness({ permissions: grantOnly('HEART_RATE'), pages: { HEART_RATE: expiredThenFresh() }, backing })
    reportNothing(first)
    await first.store.saveUploaded('HEART_RATE', inWindowUploads(1100))
    await runHealthSyncPass(first.deps)
    expect(await first.store.deferred('HEART_RATE')).toHaveLength(100)

    const second = harness({ permissions: grantOnly('HEART_RATE'), backing })
    second.setNow(NOW + 60 * 60 * 1000)
    const result = await runHealthSyncPass(second.deps)

    expect(result.types.HEART_RATE).toMatchObject({ deferredSwept: 100, deferredPending: 0 })
    expect(new Set(sweptIds(second)).size).toBe(100)
  })

  it('a queued id the record was re-created with (a newer stamp in Health Connect) is not sent as a removal', async () => {
    const newer = new Date(NOW - 12 * 60 * 60 * 1000).toISOString()
    const h = harness({
      permissions: grantOnly('HEART_RATE'),
      pages: { HEART_RATE: [page([rec('again', NOW - DAY, newer)], 'T1', false)] },
    })
    await h.store.saveDeferred('HEART_RATE', [{ id: 'again', lastModified: at(NOW - 5 * DAY) }])

    await runHealthSyncPass(h.deps)

    expect(sweptIds(h)).not.toContain('again')
    expect(await h.store.deferred('HEART_RATE')).toEqual([])
  })

  it('a refused drain keeps every queued entry and does not fail the pass', async () => {
    const h = harness({
      permissions: grantOnly('HEART_RATE'),
      pages: { HEART_RATE: [page([], null, false)] },
      postStatus: (_t, body) => (body.staleIds ? 500 : 200),
    })
    const queued = Array.from({ length: 200 }, (_, i) => ({ id: `q${i}`, lastModified: at(NOW - 5 * DAY) }))
    await h.store.saveDeferred('HEART_RATE', queued)

    const result = await runHealthSyncPass(h.deps)

    expect(result.types.HEART_RATE).toMatchObject({ status: 'synced', deferredSwept: 0, deferredPending: 200 })
    expect(await h.store.deferred('HEART_RATE')).toHaveLength(200)
  })

  it('after an erase, the next pass sends nothing: no upserts, no daily totals, no removals', async () => {
    const h = harness({
      permissions: grantOnly('STEPS'),
      pages: { STEPS: [page([], null, false)] },
      totals: [{ date: '2026-12-18', value: 8000 }],
    })
    // What the erase leaves behind: the erase time is now, and the uploaded map and queue are cleared.
    await h.store.setErasedAt(NOW)
    await h.store.saveUploaded('STEPS', {})
    await h.store.saveDeferred('STEPS', [])

    const result = await runHealthSyncPass(h.deps)

    expect(h.bodies).toEqual([])
    expect(h.readDailyTotals).not.toHaveBeenCalled()
    expect(result.types.STEPS).toMatchObject({ status: 'synced', dailyTotalDays: 0, deferredSwept: 0, deferredPending: 0 })
  })
})
