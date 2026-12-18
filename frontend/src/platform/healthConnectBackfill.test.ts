import { describe, expect, it, vi } from 'vitest'
import { backfillWindow, MAX_BACKFILL_PAGES } from './healthConnectBackfill'
import type { HcRangePage, HcUpsert } from './healthConnect'
import { BUSY } from './healthSyncLock'

const record = (id: string): HcUpsert => ({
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

/** Three pages: p1 -> p2 -> done. Each page holds two records (the last one, one). */
function threePages(): (args: { pageToken?: string }) => Promise<HcRangePage> {
  const pages: Record<string, HcRangePage> = {
    '': { records: [record('a'), record('b')], nextPageToken: 'p2', done: false },
    p2: { records: [record('c'), record('d')], nextPageToken: 'p3', done: false },
    p3: { records: [record('e')], nextPageToken: null, done: true },
  }
  return async ({ pageToken }) => pages[pageToken ?? '']
}

/** A stand-in for the native committed cursor. */
function store(initial: string | null = null) {
  let committed = initial
  return {
    get: () => committed,
    commit: vi.fn(async (_type: string, token: string) => {
      committed = token
    }),
  }
}

const base = {
  type: 'HEART_RATE' as const,
  fromIso: '2026-11-18T00:00:00Z',
  toIso: '2026-12-18T00:00:00Z',
}

describe('backfillWindow', () => {
  it('reads three bounded pages, pushes each, then commits the token once', async () => {
    const readRange = vi.fn(threePages())
    const pushPage = vi.fn(async () => true)
    const commit = vi.fn(async () => {})
    const progress: number[] = []

    const result = await backfillWindow({
      ...base,
      prepare: async () => ({ token: 'T0', fromIso: base.fromIso, toIso: base.toIso }),
      readRange,
      pushPage,
      commit,
      onProgress: (p) => progress.push(p.pagesDone),
    })

    expect(result).toEqual({ status: 'committed', pages: 3, records: 5 })
    expect(readRange.mock.calls.map((c) => c[0].pageToken)).toEqual([undefined, 'p2', 'p3'])
    expect(pushPage).toHaveBeenCalledTimes(3)
    expect(commit).toHaveBeenCalledOnce()
    expect(commit).toHaveBeenCalledWith('HEART_RATE', 'T0')
    expect(progress).toEqual([1, 2, 3])
  })

  it('a cancelled backfill never commits the token', async () => {
    const controller = new AbortController()
    const commit = vi.fn(async () => {})
    const pushPage = vi.fn(async () => {
      controller.abort()
      return true
    })

    const result = await backfillWindow({
      ...base,
      prepare: async () => ({ token: 'T0', fromIso: base.fromIso, toIso: base.toIso }),
      readRange: threePages(),
      pushPage,
      commit,
      signal: controller.signal,
    })

    expect(result).toEqual({ status: 'cancelled', pages: 1, records: 2 })
    expect(commit).not.toHaveBeenCalled()
  })

  it('cancelling before the first page reads nothing and takes no token', async () => {
    const controller = new AbortController()
    controller.abort()
    const prepare = vi.fn(async () => ({ token: 'T0', fromIso: base.fromIso, toIso: base.toIso }))
    const readRange = vi.fn(threePages())

    const result = await backfillWindow({ ...base, prepare, readRange, pushPage: async () => true, commit: async () => {}, signal: controller.signal })

    expect(result.status).toBe('cancelled')
    expect(readRange).not.toHaveBeenCalled()
  })

  it('a rejected batch stops the backfill and commits nothing', async () => {
    const commit = vi.fn(async () => {})
    const pushPage = vi.fn(async () => pushPage.mock.calls.length < 2)

    const result = await backfillWindow({ ...base, prepare: async () => ({ token: 'T0', fromIso: base.fromIso, toIso: base.toIso }), readRange: threePages(), pushPage, commit })

    expect(result).toEqual({ status: 'failed', pages: 2, records: 4, reason: 'push_rejected' })
    expect(commit).not.toHaveBeenCalled()
  })

  it('the page bound holds: a window longer than the cap fails without committing', async () => {
    const commit = vi.fn(async () => {})
    const endless: HcRangePage = { records: [record('x')], nextPageToken: 'more', done: false }

    const result = await backfillWindow({
      ...base,
      prepare: async () => ({ token: 'T0', fromIso: base.fromIso, toIso: base.toIso }),
      readRange: async () => endless,
      pushPage: async () => true,
      commit,
      maxPages: 2,
    })

    expect(result).toEqual({ status: 'failed', pages: 2, records: 2, reason: 'page_limit' })
    expect(commit).not.toHaveBeenCalled()
  })

  it('an empty window commits after its single page', async () => {
    const commit = vi.fn(async () => {})
    const empty: HcRangePage = { records: [], nextPageToken: null, done: true }

    const result = await backfillWindow({ ...base, prepare: async () => ({ token: 'T0', fromIso: base.fromIso, toIso: base.toIso }), readRange: async () => empty, pushPage: async () => true, commit })

    expect(result).toEqual({ status: 'committed', pages: 1, records: 0 })
    expect(commit).toHaveBeenCalledWith('HEART_RATE', 'T0')
  })

  it('the default page cap is the documented 500', () => {
    expect(MAX_BACKFILL_PAGES).toBe(500)
  })
})

describe('backfillWindow: one serialization point, no stale commit', () => {
  it('two concurrent runs for one type: the second waits, reads the first commit, and wins', async () => {
    const cursor = store(null)
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    const firstReadRange = vi.fn(async () => {
      await gate
      return { records: [record('f')], nextPageToken: null, done: true } as HcRangePage
    })

    const first = backfillWindow({
      ...base,
      prepare: async () => ({ token: 'T-first', fromIso: base.fromIso, toIso: base.toIso }),
      readRange: firstReadRange,
      pushPage: async () => true,
      commit: cursor.commit,
    })

    // The second run's prepare is called only once the slot is granted.
    const seenByNewer: (string | null)[] = []
    const secondPrepare = vi.fn(async () => {
      seenByNewer.push(cursor.get())
      return { token: 'T-second', fromIso: base.fromIso, toIso: base.toIso }
    })
    const second = backfillWindow({
      ...base,
      prepare: secondPrepare,
      readRange: threePages(),
      pushPage: async () => true,
      commit: cursor.commit,
    })

    expect(secondPrepare).not.toHaveBeenCalled()
    release()
    expect((await first).status).toBe('committed')
    expect((await second).status).toBe('committed')

    // The second run took its token only after the first run had committed.
    expect(seenByNewer).toEqual(['T-first'])
    expect(cursor.get()).toBe('T-second')
    expect(cursor.commit.mock.calls.map((c) => c[1])).toEqual(['T-first', 'T-second'])
  })

  it('a run that cannot get the slot in time returns BUSY and does nothing', async () => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    const holding = backfillWindow({
      ...base,
      prepare: async () => ({ token: 'T-holder', fromIso: base.fromIso, toIso: base.toIso }),
      readRange: async () => {
        await gate
        return { records: [], nextPageToken: null, done: true }
      },
      pushPage: async () => true,
      commit: async () => {},
    })
    const prepare = vi.fn(async () => ({ token: 'T-refused', fromIso: base.fromIso, toIso: base.toIso }))
    const readRange = vi.fn(threePages())
    const commit = vi.fn(async () => {})

    const refused = await backfillWindow({ ...base, prepare, readRange, pushPage: async () => true, commit, lockTimeoutMs: 5 })

    expect(refused).toEqual({ status: BUSY })
    expect(prepare).not.toHaveBeenCalled()
    expect(readRange).not.toHaveBeenCalled()
    expect(commit).not.toHaveBeenCalled()
    release()
    await holding
  })

  it('an aborted run commits nothing and releases the slot for the next run', async () => {
    const cursor = store('T-before')
    const controller = new AbortController()
    const aborted = await backfillWindow({
      ...base,
      prepare: async () => ({ token: 'T-aborted', fromIso: base.fromIso, toIso: base.toIso }),
      readRange: threePages(),
      pushPage: async () => {
        controller.abort()
        return true
      },
      commit: cursor.commit,
      signal: controller.signal,
    })

    expect(aborted.status).toBe('cancelled')
    expect(cursor.get()).toBe('T-before')

    const next = await backfillWindow({ ...base, prepare: async () => ({ token: 'T-next', fromIso: base.fromIso, toIso: base.toIso }), readRange: threePages(), pushPage: async () => true, commit: cursor.commit })
    expect(next.status).toBe('committed')
    expect(cursor.get()).toBe('T-next')
  })

  it('runs for different types do not block each other', async () => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    const heart = backfillWindow({
      ...base,
      prepare: async () => ({ token: 'T-hr', fromIso: base.fromIso, toIso: base.toIso }),
      readRange: async () => {
        await gate
        return { records: [], nextPageToken: null, done: true }
      },
      pushPage: async () => true,
      commit: async () => {},
    })
    const steps = await backfillWindow({
      ...base,
      type: 'STEPS',
      prepare: async () => ({ token: 'T-steps', fromIso: base.fromIso, toIso: base.toIso }),
      readRange: async () => ({ records: [], nextPageToken: null, done: true }),
      pushPage: async () => true,
      commit: async () => {},
    })

    expect(steps.status).toBe('committed')
    release()
    expect((await heart).status).toBe('committed')
  })
})

describe('backfillWindow: the window is derived inside the slot', () => {
  it('a queued run derives its window after the in-flight run committed, and commits what it read', async () => {
    // Clock and committed cursor move together: each commit records the instant it covers.
    let clock = 1
    let committed: string | null = null
    const commits: string[] = []
    const commit = vi.fn(async (_t: string, token: string) => {
      committed = token
      commits.push(token)
    })
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))

    // Run A: derives its window at t=1, then the world moves on (records land in the gap) while it reads.
    const aRanges: string[] = []
    const a = backfillWindow({
      ...base,
      prepare: async () => ({ token: `T@${clock}`, fromIso: committed ?? 'start', toIso: `t=${clock}` }),
      readRange: async (args) => {
        aRanges.push(args.fromIso)
        await gate
        return { records: [record('a1')], nextPageToken: null, done: true }
      },
      pushPage: async () => true,
      commit,
    })
    // Let A be granted and derive its window (at clock 1) before the gap opens.
    await new Promise((resolve) => setTimeout(resolve, 0))
    clock = 2 // records land in the gap while A is in flight

    // Run B queues behind A. Its window must come from the cursor A commits, not from a pre-wait value.
    const bRanges: string[] = []
    const bPrepared: string[] = []
    const b = backfillWindow({
      ...base,
      prepare: async () => {
        const window = { token: `T@${clock}`, fromIso: committed ?? 'start', toIso: `t=${clock}` }
        bPrepared.push(window.fromIso)
        return window
      },
      readRange: async (args) => {
        bRanges.push(args.fromIso)
        return { records: [record('b1')], nextPageToken: null, done: true }
      },
      pushPage: async () => true,
      commit,
    })

    release()
    expect((await a).status).toBe('committed')
    expect((await b).status).toBe('committed')

    expect(aRanges).toEqual(['start'])
    // B's window starts where A's commit ended, so the gap A did not cover is not skipped.
    expect(bPrepared).toEqual(['T@1'])
    expect(bRanges).toEqual(['T@1'])
    expect(commits).toEqual(['T@1', 'T@2'])
    expect(committed).toBe('T@2')
  })

  it('a queued backfill reports its position and can be cancelled while it waits', async () => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    const holding = backfillWindow({
      ...base,
      prepare: async () => ({ token: 'T-a', fromIso: base.fromIso, toIso: base.toIso }),
      readRange: async () => {
        await gate
        return { records: [], nextPageToken: null, done: true }
      },
      pushPage: async () => true,
      commit: async () => {},
    })
    const controller = new AbortController()
    const positions: number[] = []
    const prepare = vi.fn(async () => ({ token: 'T-b', fromIso: base.fromIso, toIso: base.toIso }))
    const commit = vi.fn(async () => {})
    const queued = backfillWindow({
      ...base,
      prepare,
      readRange: threePages(),
      pushPage: async () => true,
      commit,
      signal: controller.signal,
      onQueued: (p) => positions.push(p),
    })

    expect(positions).toEqual([1])
    controller.abort()
    expect(await queued).toEqual({ status: 'cancelled', pages: 0, records: 0 })
    expect(prepare).not.toHaveBeenCalled()
    expect(commit).not.toHaveBeenCalled()
    release()
    await holding
  })
})
