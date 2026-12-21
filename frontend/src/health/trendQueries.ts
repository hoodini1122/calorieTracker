import { fetchHealthDaily, fetchVitals } from '../api/client'
import {
  assertWithinLimit,
  bucketDaily,
  dayList,
  DAILY_MAX_DAYS,
  DETAIL_MAX_DAYS,
  trendRange,
  type TrendBucket,
  type TrendPoint,
} from './trends'

export interface TrendSeries {
  from: string
  to: string
  points: TrendPoint[]
}

/** The window for a bucket, checked against the read's cap. Throws before any request is made. */
function guardedWindow(bucket: TrendBucket, nowMs: number, max: number): { from: string; to: string } {
  const window = trendRange(bucket, nowMs, max)
  assertWithinLimit(window.from, window.to, max)
  return window
}

/**
 * Steps or sleep minutes per day, from the daily rollups (at most 366 days). A day the server does not
 * return, or a null metric, is a gap. Only the summed value is used.
 */
export async function fetchDailyTrend(
  metric: 'STEPS' | 'SLEEP_MIN',
  bucket: TrendBucket,
  nowMs: number = Date.now(),
): Promise<TrendSeries> {
  const { from, to } = guardedWindow(bucket, nowMs, DAILY_MAX_DAYS)
  const series = await fetchHealthDaily({ from, to, metrics: [metric] })
  const byDate = new Map(series.days.map((day) => [day.date, day.metrics[metric]?.sum ?? null]))
  const days = dayList(from, to).map((date) => ({ date, value: byDate.get(date) ?? null }))
  return { from, to, points: bucketDaily(days, bucket) }
}

/**
 * Resting heart rate: each day's average of its readings, at most 92 days. A day with no readings, or
 * only null values, is a gap.
 */
export async function fetchRestingHeartRateTrend(
  bucket: TrendBucket,
  nowMs: number = Date.now(),
): Promise<TrendSeries> {
  const { from, to } = guardedWindow(bucket, nowMs, DETAIL_MAX_DAYS)
  const readings = await fetchVitals({ type: 'RESTING_HEART_RATE', from, to })
  const perDay = new Map<string, number[]>()
  for (const reading of readings) {
    if (typeof reading.value !== 'number') continue
    const date = reading.localDate
    const list = perDay.get(date) ?? []
    list.push(reading.value)
    perDay.set(date, list)
  }
  const days = dayList(from, to).map((date) => {
    const values = perDay.get(date)
    const value = values ? values.reduce((sum, v) => sum + v, 0) / values.length : null
    return { date, value }
  })
  return { from, to, points: bucketDaily(days, bucket) }
}
