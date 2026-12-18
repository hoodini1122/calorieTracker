import { describe, expect, it } from 'vitest'
import {
  assertWithinLimit,
  bucketDaily,
  dayList,
  DAILY_MAX_DAYS,
  DETAIL_MAX_DAYS,
  inclusiveDays,
  RangeTooLarge,
  trendRange,
  weekStart,
} from './trends'

const NOW = Date.parse('2026-12-18T12:00:00Z')

describe('range limits', () => {
  it('a daily series may span 366 days, and not 367', () => {
    expect(() => assertWithinLimit('2025-12-18', '2026-12-18', DAILY_MAX_DAYS)).not.toThrow()
    expect(() => assertWithinLimit('2025-12-17', '2026-12-18', DAILY_MAX_DAYS)).toThrow(RangeTooLarge)
  })
  it('detail reads are limited to 92 days', () => {
    expect(() => assertWithinLimit('2026-09-18', '2026-12-18', DETAIL_MAX_DAYS)).not.toThrow()
    expect(() => assertWithinLimit('2026-09-17', '2026-12-18', DETAIL_MAX_DAYS)).toThrow(RangeTooLarge)
  })
  it('every trend window is within the limit of the read that uses it', () => {
    for (const bucket of ['week', 'month'] as const) {
      const daily = trendRange(bucket, NOW, DAILY_MAX_DAYS)
      const detail = trendRange(bucket, NOW, DETAIL_MAX_DAYS)
      expect(inclusiveDays(daily.from, daily.to)).toBeLessThanOrEqual(DAILY_MAX_DAYS)
      expect(inclusiveDays(detail.from, detail.to)).toBeLessThanOrEqual(DETAIL_MAX_DAYS)
    }
  })
  it('the weekly window is 84 days and the monthly detail window is the 92-day cap', () => {
    const week = trendRange('week', NOW, DAILY_MAX_DAYS)
    expect(inclusiveDays(week.from, week.to)).toBe(84)
    const month = trendRange('month', NOW, DETAIL_MAX_DAYS)
    expect(inclusiveDays(month.from, month.to)).toBe(92)
  })
})

describe('day list', () => {
  it('lists every date in the window, so a missing day is a gap rather than skipped', () => {
    expect(dayList('2026-12-30', '2027-01-02')).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'])
  })
})

describe('buckets: null is a gap, zero is a real zero', () => {
  it('a bucket with only null days is a gap, not zero', () => {
    const points = bucketDaily(
      [
        { date: '2026-12-14', value: null },
        { date: '2026-12-15', value: null },
      ],
      'week',
    )
    expect(points).toEqual([{ label: '2026-12-14', value: null }])
  })
  it('a bucket of a zero day is zero, and a mixed bucket averages only its days with data', () => {
    const zero = bucketDaily([{ date: '2026-12-14', value: 0 }], 'week')
    expect(zero[0]!.value).toBe(0)
    const mixed = bucketDaily(
      [
        { date: '2026-12-14', value: 8000 },
        { date: '2026-12-15', value: null },
        { date: '2026-12-16', value: 4000 },
      ],
      'week',
    )
    expect(mixed[0]!.value).toBe(6000)
  })
  it('weeks start on Monday', () => {
    expect(weekStart('2026-12-18')).toBe('2026-12-14')
    expect(weekStart('2026-12-14')).toBe('2026-12-14')
  })
})
