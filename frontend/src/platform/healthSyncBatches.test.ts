import { describe, expect, it, vi } from 'vitest'
import { packRequests, pushPageThenCommit, RECORD_BUDGET, SAMPLE_BUDGET } from './healthSyncBatches'
import type { HcUpsert } from './healthConnect'

const record = (id: string, samples: number): HcUpsert => ({
  id,
  lastModified: '2026-12-18T07:00:00Z',
  dataOrigin: 'com.example',
  start: '2026-12-18T06:00:00Z',
  end: '2026-12-18T06:10:00Z',
  startOffsetSec: 0,
  endOffsetSec: 0,
  value: null,
  value2: null,
  subtype: null,
  location: null,
  title: null,
  samples: Array.from({ length: samples }, (_, i) => ({ t: '2026-12-18T06:00:00Z', bpm: 60 + (i % 5) })),
  stages: null,
})

describe('packRequests', () => {
  it('a 100-record page holding 30,000 samples becomes two requests, each within budget', () => {
    const page = Array.from({ length: 100 }, (_, i) => record(`r${i}`, 300))

    const requests = packRequests(page)

    expect(requests).toHaveLength(2)
    for (const request of requests) {
      const samples = request.reduce((sum, r) => sum + (r.samples?.length ?? 0), 0)
      expect(samples).toBeLessThanOrEqual(SAMPLE_BUDGET)
      expect(request.length).toBeLessThanOrEqual(RECORD_BUDGET)
    }
    expect(requests.flat().map((r) => r.id)).toEqual(page.map((r) => r.id))
  })

  it('never splits a record, and keeps the order', () => {
    const page = [record('a', 15_000), record('b', 15_000), record('c', 1)]

    const requests = packRequests(page)

    expect(requests.map((req) => req.map((r) => r.id))).toEqual([['a'], ['b', 'c']])
  })

  it('a record over the sample budget cannot be packed', () => {
    expect(() => packRequests([record('huge', SAMPLE_BUDGET + 1)])).toThrow(/over the 20000 budget/)
  })

  it('the record budget also splits requests', () => {
    const page = Array.from({ length: RECORD_BUDGET + 1 }, (_, i) => record(`r${i}`, 0))
    expect(packRequests(page)).toHaveLength(2)
  })
})

describe('pushPageThenCommit', () => {
  it('commits the page token once, after both requests were accepted', async () => {
    const page = Array.from({ length: 100 }, (_, i) => record(`r${i}`, 300))
    const pushRequest = vi.fn(async () => true)
    const commit = vi.fn(async () => {})

    const result = await pushPageThenCommit({ type: 'HEART_RATE', token: 'T1', records: page, pushRequest, commit })

    expect(result).toEqual({ status: 'committed', requests: 2 })
    expect(pushRequest).toHaveBeenCalledTimes(2)
    expect(commit).toHaveBeenCalledOnce()
    expect(commit).toHaveBeenCalledWith('HEART_RATE', 'T1')
  })

  it('a rejected second request means no commit', async () => {
    const page = Array.from({ length: 100 }, (_, i) => record(`r${i}`, 300))
    let calls = 0
    const commit = vi.fn(async () => {})

    const result = await pushPageThenCommit({
      type: 'HEART_RATE',
      token: 'T1',
      records: page,
      pushRequest: async () => {
        calls += 1
        return calls === 1
      },
      commit,
    })

    expect(result).toEqual({ status: 'failed', requestsAccepted: 1 })
    expect(commit).not.toHaveBeenCalled()
  })
})
