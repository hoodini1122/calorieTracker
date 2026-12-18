import { describe, expect, it, vi } from 'vitest'
import type { HcChangesPage, HcUpsert } from './healthConnect'
import { syncIncremental } from './healthSyncIncremental'
import { BUSY } from './healthSyncLock'

const upsert = (id: string): HcUpsert => ({
  id,
  lastModified: '2026-12-18T07:00:00Z',
  dataOrigin: 'com.example',
  start: '2026-12-18T06:00:00Z',
  end: '2026-12-18T06:01:00Z',
  startOffsetSec: 0,
  endOffsetSec: 0,
  value: 70,
  value2: null,
  subtype: null,
  location: null,
  title: null,
  samples: null,
  stages: null,
})

const page = (ids: string[], nextToken: string | null, hasMore: boolean): HcChangesPage => ({
  upserts: ids.map(upsert),
  deletions: [],
  nextToken,
  hasMore,
  tokenExpired: false,
  backfillRequired: false,
})

/** A stand-in for the native store: reads use the committed cursor unless one is passed. */
function nativeStore(initial: string | null) {
  let committed = initial
  const seen: (string | null)[] = []
  return {
    committedValue: () => committed,
    seen,
    readChanges: vi.fn(async (_type: string, fromToken?: string): Promise<HcChangesPage> => {
      const token = fromToken ?? committed
      seen.push(token)
      return token === 'C0' ? page(['x'], 'C1', false) : page(['y'], 'C2', false)
    }),
    commit: vi.fn(async (_type: string, token: string) => {
      committed = token
    }),
  }
}

describe('syncIncremental', () => {
  it('pages from the committed cursor, commits each accepted page in order', async () => {
    const readChanges = vi.fn(async (_type: string, _from?: string): Promise<HcChangesPage> => page([], null, false))
      .mockResolvedValueOnce(page(['a'], 'T1', true))
      .mockResolvedValueOnce(page(['b'], 'T2', false))
    const commit = vi.fn(async (_type: string, _token: string) => {})

    const result = await syncIncremental({
      type: 'STEPS',
      readChanges,
      pushRequest: async () => true,
      commit,
    })

    expect(result).toEqual({ status: 'committed', pages: 2, records: 2, deletions: 0 })
    expect(readChanges.mock.calls.map((c) => c[1])).toEqual([undefined, 'T1'])
    expect(commit.mock.calls.map((c) => c[1])).toEqual(['T1', 'T2'])
  })

  it('a rejected page commits nothing for itself; earlier accepted pages stay committed', async () => {
    const readChanges = vi.fn(async (_type: string, _from?: string): Promise<HcChangesPage> => page([], null, false))
      .mockResolvedValueOnce(page(['a'], 'T1', true))
      .mockResolvedValueOnce(page(['b'], 'T2', false))
    const commit = vi.fn(async (_type: string, _token: string) => {})
    let calls = 0

    const result = await syncIncremental({
      type: 'STEPS',
      readChanges,
      pushRequest: async () => {
        calls += 1
        return calls === 1
      },
      commit,
    })

    expect(result).toEqual({ status: 'failed', pages: 1, reason: 'push_rejected' })
    expect(commit.mock.calls.map((c) => c[1])).toEqual(['T1'])
  })

  it('backfillRequired pushes nothing and commits nothing; the token is handed back', async () => {
    const readChanges = vi.fn(async () => ({ ...page([], 'FRESH', false), backfillRequired: true }))
    const pushRequest = vi.fn(async () => true)
    const commit = vi.fn(async (_type: string, _token: string) => {})

    const result = await syncIncremental({ type: 'STEPS', readChanges, pushRequest, commit })

    expect(result).toEqual({ status: 'backfill_required', token: 'FRESH' })
    expect(pushRequest).not.toHaveBeenCalled()
    expect(commit).not.toHaveBeenCalled()
  })

  it('deletions are pushed and counted', async () => {
    const readChanges = vi.fn(async () => ({ ...page([], 'T1', false), deletions: ['gone-1', 'gone-2'] }))
    const pushRequest = vi.fn(async () => true)

    const result = await syncIncremental({ type: 'STEPS', readChanges, pushRequest, commit: async () => {} })

    expect(result).toEqual({ status: 'committed', pages: 1, records: 0, deletions: 2 })
    expect(pushRequest).toHaveBeenCalledWith([], ['gone-1', 'gone-2'])
  })

  it('two concurrent syncs for one type: the second waits and continues from the first commit', async () => {
    const native = nativeStore('C0')
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    const slowRead = vi.fn(async (type: string, fromToken?: string) => {
      await gate
      return native.readChanges(type, fromToken)
    })

    const first = syncIncremental({ type: 'STEPS', readChanges: slowRead, pushRequest: async () => true, commit: native.commit })
    const second = syncIncremental({ type: 'STEPS', readChanges: native.readChanges, pushRequest: async () => true, commit: native.commit })

    expect(native.readChanges).not.toHaveBeenCalled()
    release()
    expect((await first).status).toBe('committed')
    expect((await second).status).toBe('committed')

    // The second run read from C1, the first run's commit, not from the stale C0 it started with.
    expect(native.seen).toEqual(['C0', 'C1'])
    expect(native.committedValue()).toBe('C2')
  })

  it('a queued sync that exceeds the lock timeout returns BUSY and reads nothing', async () => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    const holding = syncIncremental({
      type: 'STEPS',
      readChanges: async () => {
        await gate
        return page([], null, false)
      },
      pushRequest: async () => true,
      commit: async () => {},
    })
    const readChanges = vi.fn(async () => page([], 'T', false))

    const refused = await syncIncremental({ type: 'STEPS', readChanges, pushRequest: async () => true, commit: async () => {}, lockTimeoutMs: 5 })

    expect(refused).toEqual({ status: BUSY })
    expect(readChanges).not.toHaveBeenCalled()
    release()
    await holding
  })

  it('an aborted sync before its first page leaves the committed token alone', async () => {
    const native = nativeStore('C0')
    const controller = new AbortController()
    controller.abort()

    const result = await syncIncremental({ type: 'STEPS', readChanges: native.readChanges, pushRequest: async () => true, commit: native.commit, signal: controller.signal })

    expect(result.status).toBe('cancelled')
    expect(native.commit).not.toHaveBeenCalled()
    expect(native.committedValue()).toBe('C0')
  })
})
