import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as client from '../api/client'
import { fetchDailyTrend, fetchRestingHeartRateTrend } from './trendQueries'
import { inclusiveDays } from './trends'

vi.mock('../api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/client')>()
  return { ...actual, fetchHealthDaily: vi.fn(), fetchVitals: vi.fn() }
})

// Fixed local noon so the window's days are unambiguous.
const NOW = new Date(2026, 11, 18, 12, 0, 0).getTime()

beforeEach(() => {
  vi.clearAllMocks()
})

describe('daily trend', () => {
  it('a day the server does not return is a gap, a null metric is a gap, and a zero is zero', async () => {
    vi.mocked(client.fetchHealthDaily).mockResolvedValue({
      from: '2026-12-16',
      to: '2026-12-18',
      days: [
        { date: '2026-12-16', metrics: { STEPS: { sum: 8000, min: 0, max: 0, avg: 0, count: 1 } } },
        { date: '2026-12-17', metrics: { STEPS: null } },
        { date: '2026-12-18', metrics: { STEPS: { sum: 0, min: 0, max: 0, avg: 0, count: 1 } } },
      ],
    })
    const series = await fetchDailyTrend('STEPS', 'week', NOW)
    const values = series.points.map((p) => p.value)
    // 12 weeks back from 2026-12-18: the last bucket (week of 2026-12-14) holds 16th-18th only as days.
    expect(values[values.length - 1]).toBe(4000)
    expect(values.every((v) => v === null || v >= 0)).toBe(true)
    expect(values).toContain(null)
  })

  it('a window with no returned days at all is all gaps, never zero', async () => {
    vi.mocked(client.fetchHealthDaily).mockResolvedValue({ from: '', to: '', days: [] })
    const series = await fetchDailyTrend('SLEEP_MIN', 'week', NOW)
    expect(series.points.every((p) => p.value === null)).toBe(true)
  })

  it('every request is inside the 366-day daily cap, and the weekly window is 84 days', async () => {
    vi.mocked(client.fetchHealthDaily).mockResolvedValue({ from: '', to: '', days: [] })
    await fetchDailyTrend('STEPS', 'week', NOW)
    await fetchDailyTrend('STEPS', 'month', NOW)
    const calls = vi.mocked(client.fetchHealthDaily).mock.calls.map(([input]) => input)
    for (const input of calls) expect(inclusiveDays(input.from, input.to)).toBeLessThanOrEqual(366)
    expect(inclusiveDays(calls[0]!.from, calls[0]!.to)).toBe(84)
    expect(calls[0]!.metrics).toEqual(['STEPS'])
  })
})

describe('resting heart rate trend', () => {
  it('averages a day\'s readings, skips null values, and leaves a day with no readings as a gap', async () => {
    const day = new Date(NOW).toISOString()
    vi.mocked(client.fetchVitals).mockResolvedValue([
      { localDate: '2026-12-18', startTime: day, endTime: day, value: 60, value2: null, subtype: null, location: null, dataOrigin: 'x' },
      { localDate: '2026-12-18', startTime: day, endTime: day, value: 62, value2: null, subtype: null, location: null, dataOrigin: 'x' },
      { localDate: '2026-12-18', startTime: day, endTime: day, value: null, value2: null, subtype: null, location: null, dataOrigin: 'x' },
    ] as never)
    const series = await fetchRestingHeartRateTrend('week', NOW)
    expect(series.points[series.points.length - 1]!.value).toBe(61)
    expect(series.points.some((p) => p.value === null)).toBe(true)
  })

  it('requests at most 92 days, for both buckets', async () => {
    vi.mocked(client.fetchVitals).mockResolvedValue([])
    await fetchRestingHeartRateTrend('week', NOW)
    await fetchRestingHeartRateTrend('month', NOW)
    for (const [input] of vi.mocked(client.fetchVitals).mock.calls) {
      expect(input.type).toBe('RESTING_HEART_RATE')
      expect(inclusiveDays(input.from, input.to)).toBeLessThanOrEqual(92)
    }
  })
})
