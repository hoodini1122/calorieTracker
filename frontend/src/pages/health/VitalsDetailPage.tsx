import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, type UseQueryResult } from '@tanstack/react-query'
import { fetchLatestVitals, fetchVitals, type HealthLatestVital, type HealthVitalReading } from '../../api/client'
import { formatMetric, queryCardState, type CardState } from '../../health/healthView'
import { assertWithinLimit, dayList, DETAIL_MAX_DAYS, isoDay, type TrendPoint } from '../../health/trends'
import { useHealthAccess, typeAccessState, type HealthAccess } from '../../health/useHealthAccess'
import type { HcType } from '../../platform/healthConnect'
import { HealthCard } from './HealthCard'
import { TrendChart } from './TrendChart'

const WINDOW_DAYS = 14

interface VitalConfig {
  type: HcType
  recordType: string
  title: string
  unit: string
  color: string
  fractionDigits: number
}

/** The latest reading and 14-day trend per vital type. A missing type is "no data"; a null value is empty, never zero. */
const VITALS: VitalConfig[] = [
  { type: 'RESTING_HEART_RATE', recordType: 'RESTING_HEART_RATE', title: 'Resting heart rate', unit: 'bpm', color: '#e11d48', fractionDigits: 0 },
  { type: 'HRV_RMSSD', recordType: 'HRV_RMSSD', title: 'Heart rate variability', unit: 'ms', color: '#0284c7', fractionDigits: 0 },
  { type: 'OXYGEN_SATURATION', recordType: 'OXYGEN_SATURATION', title: 'Blood oxygen', unit: '%', color: '#0891b2', fractionDigits: 1 },
  { type: 'RESPIRATORY_RATE', recordType: 'RESPIRATORY_RATE', title: 'Respiratory rate', unit: 'breaths/min', color: '#2f6b4f', fractionDigits: 1 },
  { type: 'BODY_TEMPERATURE', recordType: 'BODY_TEMPERATURE', title: 'Body temperature', unit: '°C', color: '#d97706', fractionDigits: 1 },
]

function recentWindow(nowMs: number = Date.now()): { from: string; to: string } {
  const start = new Date(nowMs)
  start.setDate(start.getDate() - (WINDOW_DAYS - 1))
  const range = { from: isoDay(start.getTime()), to: isoDay(nowMs) }
  assertWithinLimit(range.from, range.to, DETAIL_MAX_DAYS)
  return range
}

/** Daily average of readings per calendar day. Missing days and null values remain null (gaps), never zero. */
function buildVitalPoints(readings: HealthVitalReading[], from: string, to: string): TrendPoint[] {
  const perDay = new Map<string, number[]>()
  for (const reading of readings) {
    if (typeof reading.value !== 'number' || !Number.isFinite(reading.value)) continue
    const list = perDay.get(reading.localDate) ?? []
    list.push(reading.value)
    perDay.set(reading.localDate, list)
  }
  return dayList(from, to).map((date) => {
    const values = perDay.get(date)
    const value = values && values.length > 0 ? values.reduce((sum, v) => sum + v, 0) / values.length : null
    return { label: date, value }
  })
}

function VitalMetricCard({
  vital,
  access,
  latestQuery,
  range,
}: {
  vital: VitalConfig
  access: HealthAccess | undefined
  latestQuery: UseQueryResult<HealthLatestVital[], Error>
  range: { from: string; to: string }
}) {
  const degraded = typeAccessState(access, vital.type)
  const item = latestQuery.data?.find((v) => v.recordType === vital.recordType)
  const state: CardState =
    degraded ?? queryCardState(latestQuery, () => formatMetric(item?.value ?? null, vital.unit))

  const seriesQuery = useQuery({
    queryKey: ['health', 'vitals', 'series', vital.type, range.from, range.to],
    queryFn: () => fetchVitals({ type: vital.type, from: range.from, to: range.to }),
    enabled: degraded === null,
  })

  const points = seriesQuery.data ? buildVitalPoints(seriesQuery.data, range.from, range.to) : []
  const hasSeriesData = points.some((p) => p.value !== null)
  const showSeriesSection = !degraded && !latestQuery.isLoading && !latestQuery.isError

  return (
    <HealthCard
      key={vital.type}
      title={vital.title}
      state={state}
      emptyText="No reading recorded yet."
      onRetry={() => void latestQuery.refetch()}
    >
      {item && !degraded && <p className="product-meta">Latest reading from your device.</p>}

      {showSeriesSection && (seriesQuery.isLoading || seriesQuery.isError || hasSeriesData || item) && (
        <div className="vital-chart-panel">
          <div className="vital-chart-header">
            <span className="vital-chart-title">Last {WINDOW_DAYS} days</span>
            <span className="vital-chart-range">
              {range.from.slice(5)} – {range.to.slice(5)}
            </span>
          </div>

          {seriesQuery.isLoading && <p className="product-meta vital-chart-status">Loading trend…</p>}

          {seriesQuery.isError && (
            <div className="vital-chart-status">
              <p className="product-meta">Could not load the {WINDOW_DAYS}-day trend.</p>
              <button type="button" className="button-secondary" onClick={() => void seriesQuery.refetch()}>
                Retry chart
              </button>
            </div>
          )}

          {!seriesQuery.isLoading && !seriesQuery.isError && hasSeriesData && (
            <TrendChart
              variant="area"
              label={vital.title}
              unit={vital.unit}
              points={points}
              color={vital.color}
              fractionDigits={vital.fractionDigits}
            />
          )}

          {!seriesQuery.isLoading && !seriesQuery.isError && !hasSeriesData && item && (
            <p className="product-meta vital-chart-status">No readings in the last {WINDOW_DAYS} days.</p>
          )}
        </div>
      )}
    </HealthCard>
  )
}

export default function VitalsDetailPage() {
  const access = useHealthAccess()
  const [range] = useState(() => recentWindow())
  const vitalsQuery = useQuery({
    queryKey: ['health', 'vitals', 'latest'],
    queryFn: fetchLatestVitals,
  })

  return (
    <main className="mobile-page health-page vitals-page">
      <div className="diary-header">
        <div>
          <p className="sheet-kicker">Health</p>
          <h2>Vitals</h2>
          <p className="product-meta">
            Latest reading and {WINDOW_DAYS}-day trend ({range.from} to {range.to}).
          </p>
        </div>
        <Link to="/health">Back</Link>
      </div>

      {VITALS.map((vital) => (
        <VitalMetricCard
          key={vital.type}
          vital={vital}
          access={access.data}
          latestQuery={vitalsQuery}
          range={range}
        />
      ))}
    </main>
  )
}
