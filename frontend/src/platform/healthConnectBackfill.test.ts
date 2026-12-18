import { describe, expect, it, vi } from 'vitest'
import { backfillWindow, MAX_BACKFILL_PAGES } from './healthConnectBackfill'
import type { HcRangePage, HcUpsert } from './healthConnect'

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

/** Three pages: p1 -> p2 -> done. Each page holds two records. */
function threePages(): (args: { pageToken?: string }) => Promise<HcRangePage> {
  const pages: Record<string, HcRangePage> = {
    '': { records: [record('a'), record('b')], nextPageToken: 'p2', done: false },
    p2: { records: [record('c'), record('d')], nextPageToken: 'p3', done: false },
    p3: { records: [record('e')], nextPageToken: null, done: true },
  }
  return async ({ pageToken }) => pages[pageToken ?? '']
}

const window = { type: 'HEART_RATE' as const, fromIso: '2026-11-18T00:00:00Z', toIso: '2026-12-18T00:00:00Z', token: 'T0' }

describe('backfillWindow', () => {
  it('reads three bounded pages, pushes each, then commits the token once', async () => {
    const readRange = vi.fn(threePages())
    const pushPage = vi.fn(async () => true)
    const commit = vi.fn(async () => {})
    const progress: number[] = []

    const result = await backfillWindow({
      ...window,
      readRange,
      pushPage,
      commit,
      onProgress: (p) => progress.push(p.pagesDone),
    })

    expect(result).toEqual({ status: 'committed', pages: 3, records: 5 })
    expect(readRange).toHaveBeenCalledTimes(3)
    expect(readRange.mock.calls.map((c) => c[0].pageToken)).toEqual([undefined, 'p2', 'p3'])
    expect(pushPage).toHaveBeenCalledTimes(3)
    expect(commit).toHaveBeenCalledOnce()
    expect(commit).toHaveBeenCalledWith('HEART_RATE', 'T0')
    expect(progress).toEqual([1, 2, 3])
  })

  it('a cancelled backfill never commits the token', async () => {
    const controller = new AbortController()
    const commit = vi.fn(async () => {})
    const readRange = vi.fn(threePages())
    const pushPage = vi.fn(async () => {
      if (pushPage.mock.calls.length === 1) controller.abort()
      return true
    })

    const result = await backfillWindow({
      ...window,
      readRange,
      pushPage,
      commit,
      signal: controller.signal,
    })

    expect(result).toEqual({ status: 'cancelled', pages: 1, records: 2 })
    expect(readRange).toHaveBeenCalledTimes(1)
    expect(commit).not.toHaveBeenCalled()
  })

  it('cancelling before the first page reads nothing', async () => {
    const controller = new AbortController()
    controller.abort()
    const readRange = vi.fn(threePages())
    const commit = vi.fn(async () => {})

    const result = await backfillWindow({ ...window, readRange, pushPage: async () => true, commit, signal: controller.signal })

    expect(result.status).toBe('cancelled')
    expect(readRange).not.toHaveBeenCalled()
    expect(commit).not.toHaveBeenCalled()
  })

  it('a rejected batch stops the backfill and commits nothing', async () => {
    const commit = vi.fn(async () => {})
    const pushPage = vi.fn(async () => pushPage.mock.calls.length < 2)

    const result = await backfillWindow({ ...window, readRange: threePages(), pushPage, commit })

    expect(result).toEqual({ status: 'failed', pages: 2, records: 4, reason: 'push_rejected' })
    expect(commit).not.toHaveBeenCalled()
  })

  it('the page bound holds: a window longer than the cap fails without committing', async () => {
    const commit = vi.fn(async () => {})
    const endless: HcRangePage = { records: [record('x')], nextPageToken: 'more', done: false }

    const result = await backfillWindow({
      ...window,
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

    const result = await backfillWindow({
      ...window,
      readRange: async () => empty,
      pushPage: async () => true,
      commit,
    })

    expect(result).toEqual({ status: 'committed', pages: 1, records: 0 })
    expect(commit).toHaveBeenCalledWith('HEART_RATE', 'T0')
  })

  it('the default page cap is the documented 500', () => {
    expect(MAX_BACKFILL_PAGES).toBe(500)
  })
})

describe('backfillWindow serialization per record type', () => {
  /** A readRange whose first call waits on a gate, so a second run can start while the first is in flight. */
  function gatedRead(): { readRange: (a: { pageToken?: string }) => Promise<HcRangePage>; release: () => void } {
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    const readRange = vi.fn(async () => {
      await gate
      return { records: [record('g')], nextPageToken: null, done: true } as HcRangePage
    })
    return { readRange, release }
  }

  it('two concurrent runs for the same type: the second is refused, only the first pages and commits', async () => {
    const first = gatedRead()
    const firstCommit = vi.fn(async () => {})
    const firstRun = backfillWindow({
      ...window,
      token: 'T-first',
      readRange: first.readRange,
      pushPage: async () => true,
      commit: firstCommit,
    })

    const secondReadRange = vi.fn(threePages())
    const secondCommit = vi.fn(async () => {})
    const second = await backfillWindow({
      ...window,
      token: 'T-second',
      readRange: secondReadRange,
      pushPage: async () => true,
      commit: secondCommit,
    })

    expect(second).toEqual({ status: 'busy' })
    expect(secondReadRange).not.toHaveBeenCalled()
    expect(secondCommit).not.toHaveBeenCalled()

    first.release()
    expect((await firstRun).status).toBe('committed')
    expect(firstCommit).toHaveBeenCalledOnce()
    expect(firstCommit).toHaveBeenCalledWith('HEART_RATE', 'T-first')
  })

  it('the slot is released after a run, so the next run for that type proceeds', async () => {
    const commit = vi.fn(async () => {})
    await backfillWindow({ ...window, readRange: threePages(), pushPage: async () => true, commit })

    const again = vi.fn(threePages())
    const result = await backfillWindow({ ...window, token: 'T-next', readRange: again, pushPage: async () => true, commit })

    expect(result.status).toBe('committed')
    expect(commit).toHaveBeenLastCalledWith('HEART_RATE', 'T-next')
  })

  it('runs for different types do not block each other', async () => {
    const gate = gatedRead()
    const heart = backfillWindow({ ...window, readRange: gate.readRange, pushPage: async () => true, commit: async () => {} })
    const steps = await backfillWindow({
      ...window,
      type: 'STEPS',
      token: 'T-steps',
      readRange: async () => ({ records: [], nextPageToken: null, done: true }),
      pushPage: async () => true,
      commit: async () => {},
    })

    expect(steps.status).toBe('committed')
    gate.release()
    expect((await heart).status).toBe('committed')
  })

  it('an aborted run commits nothing and releases its slot', async () => {
    const controller = new AbortController()
    const commit = vi.fn(async () => {})
    const aborted = await backfillWindow({
      ...window,
      readRange: threePages(),
      pushPage: async () => {
        controller.abort()
        return true
      },
      commit,
      signal: controller.signal,
    })

    expect(aborted.status).toBe('cancelled')
    expect(commit).not.toHaveBeenCalled()

    const next = await backfillWindow({ ...window, token: 'T-after', readRange: threePages(), pushPage: async () => true, commit })
    expect(next.status).toBe('committed')
    expect(commit).toHaveBeenCalledOnce()
    expect(commit).toHaveBeenCalledWith('HEART_RATE', 'T-after')
  })

  it('a refused run performs no read, push or commit', async () => {
    const gate = gatedRead()
    const inFlight = backfillWindow({ ...window, readRange: gate.readRange, pushPage: async () => true, commit: async () => {} })
    const pushPage = vi.fn(async () => true)

    const refused = await backfillWindow({ ...window, readRange: threePages(), pushPage, commit: async () => {} })

    expect(refused).toEqual({ status: 'busy' })
    expect(pushPage).not.toHaveBeenCalled()
    gate.release()
    await inFlight
  })
})
