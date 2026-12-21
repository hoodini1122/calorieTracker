/**
 * Trend windows and buckets. Pure, so the rules are tested without rendering or fetching.
 *
 * The server's limits (services/health-service HealthReadService): a daily series spans at most 366 days;
 * the detail reads (vitals, sleep, exercise) span at most 92. A request beyond its limit is never made.
 */
export const DAILY_MAX_DAYS = 366
export const DETAIL_MAX_DAYS = 92

export class RangeTooLarge extends Error {
  constructor(days: number, max: number) {
    super(`range of ${days} days exceeds the ${max}-day limit`)
    this.name = 'RangeTooLarge'
  }
}

const DAY_MS = 24 * 60 * 60 * 1000

/** The local calendar date of an instant, as yyyy-mm-dd. */
export function isoDay(ms: number): string {
  const d = new Date(ms)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** The inclusive day count between two yyyy-mm-dd dates. */
export function inclusiveDays(from: string, to: string): number {
  const a = Date.parse(`${from}T00:00:00Z`)
  const b = Date.parse(`${to}T00:00:00Z`)
  return Math.round((b - a) / DAY_MS) + 1
}

/** Every yyyy-mm-dd date from `from` to `to`, inclusive, in order. */
export function dayList(from: string, to: string): string[] {
  const out: string[] = []
  const end = Date.parse(`${to}T00:00:00Z`)
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= end; t += DAY_MS) {
    out.push(new Date(t).toISOString().slice(0, 10))
  }
  return out
}

/** Throws RangeTooLarge when the range is longer than the limit. Checked before every request. */
export function assertWithinLimit(from: string, to: string, max: number): void {
  const days = inclusiveDays(from, to)
  if (days > max) throw new RangeTooLarge(days, max)
}

export type TrendBucket = 'week' | 'month'

/**
 * The window for a bucket, ending today. Weekly is 12 weeks (84 days). Monthly is up to a year, capped at
 * the given limit, so a 92-day detail read gives about three months. Calendar arithmetic keeps the day
 * count exact across daylight-saving changes.
 */
export function trendRange(bucket: TrendBucket, nowMs: number, max: number): { from: string; to: string } {
  const days = bucket === 'week' ? 84 : Math.min(365, max)
  const start = new Date(nowMs)
  start.setDate(start.getDate() - (days - 1))
  return { from: isoDay(start.getTime()), to: isoDay(nowMs) }
}

export interface TrendPoint {
  label: string
  /** null is a gap: no data in the bucket. 0 is a real zero. */
  value: number | null
}

/**
 * Buckets daily values (null = no data) into weeks or months. A bucket's value is the average of its days
 * that have data. A bucket with no data is null, never zero.
 */
export function bucketDaily(days: Array<{ date: string; value: number | null }>, bucket: TrendBucket): TrendPoint[] {
  const groups = new Map<string, number[]>()
  for (const day of days) {
    const key = bucket === 'month' ? day.date.slice(0, 7) : weekStart(day.date)
    const list = groups.get(key) ?? []
    if (day.value !== null) list.push(day.value)
    groups.set(key, list)
  }
  return [...groups.entries()].map(([label, values]) => ({
    label,
    value: values.length === 0 ? null : values.reduce((sum, v) => sum + v, 0) / values.length,
  }))
}

/** The Monday of the week containing a yyyy-mm-dd date, as yyyy-mm-dd. */
export function weekStart(date: string): string {
  const d = new Date(`${date}T00:00:00Z`)
  const offset = (d.getUTCDay() + 6) % 7
  return new Date(d.getTime() - offset * DAY_MS).toISOString().slice(0, 10)
}
