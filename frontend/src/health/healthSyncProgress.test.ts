import { describe, expect, it, vi } from 'vitest'
import { MapBackedStore } from './pendingStore'
import { runHealthSyncPass, type SyncStatus, type SyncDeps } from './syncHealth'
import type { HcRangePage, HcUpsert } from '../platform/healthConnect'

const NOW = Date.parse('2026-12-18T12:00:00Z')
const record = (id: string): HcUpsert => ({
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
  samples: null,
  stages: null,
})

/** A three-page backfill for heart rate, with the token fixed at start. */
function backfillDeps(overrides: Partial<SyncDeps>, statuses: SyncStatus[]): SyncDeps {
  let id = 0
  const pages: Record<string, HcRangePage> = {
    '': { records: [record('a')], nextPageToken: 'p2', done: false },
    p2: { records: [record('b')], nextPageToken: 'p3', done: false },
    p3: { records: [record('c')], nextPageToken: null, done: true },
  }
  let started = 0
  return {
    now: () => NOW,
    newId: () => `id-${++id}`,
    zone: () => 'Europe/Amsterdam',
    getStatus: async () => ({ availability: 'available', backgroundReadSupported: false }),
    getPermissions: async () =>
      ({ HEART_RATE: 'GRANTED' }) as never,
    readChanges: vi.fn(async () => {
      started += 1
      return started === 1
        ? { upserts: [], deletions: [], nextToken: 'EXP', hasMore: false, tokenExpired: true, backfillRequired: true }
        : { upserts: [], deletions: [], nextToken: 'FRESH', hasMore: false, tokenExpired: false, backfillRequired: true }
    }),
    readRange: vi.fn(async ({ pageToken }) => pages[pageToken ?? '']!),
    readDailyTotals: async () => [],
    commit: vi.fn(async () => {}),
    postBatch: async () => 200,
    store: new MapBackedStore('progress-user'),
    onStatus: (_type, status) => statuses.push(status),
    ...overrides,
  }
}

describe('first-sync progress and cancellation', () => {
  it('reports the page count as each page of a backfill is read', async () => {
    const statuses: SyncStatus[] = []
    const deps = backfillDeps({}, statuses)

    const result = await runHealthSyncPass(deps)

    expect(result.types.HEART_RATE).toMatchObject({ status: 'synced' })
    const pages = statuses.filter((s): s is Extract<SyncStatus, { state: 'page' }> => s.state === 'page').map((s) => s.pages)
    expect(pages).toEqual([1, 2, 3])
  })

  it('cancelling mid-backfill leaves a consistent state: no commit, and the owed progress is kept for resume', async () => {
    const controller = new AbortController()
    const statuses: SyncStatus[] = []
    const deps = backfillDeps(
      {
        signal: controller.signal,
        onStatus: (_type, status) => {
          statuses.push(status)
          if (status.state === 'page' && status.pages === 1) controller.abort()
        },
      },
      statuses,
    )

    const result = await runHealthSyncPass(deps)

    expect(result.types.HEART_RATE).toEqual({ status: 'cancelled' })
    expect(deps.commit).not.toHaveBeenCalled()
    // The token is not committed, and the pending backfill is still in the store, so the next pass resumes.
    const pending = await deps.store.load('HEART_RATE')
    expect(pending?.backfill?.token).toBe('FRESH')
    expect(pending?.backfill?.pagesDone).toBe(1)
  })
})
