import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { DashboardCard } from '../../ui/Card'
import { fetchDailyTrend, fetchRestingHeartRateTrend, type TrendSeries } from '../../health/trendQueries'
import { isWebReadOnly, typeAccessState, useHealthAccess, type HealthAccess } from '../../health/useHealthAccess'
import type { TrendBucket } from '../../health/trends'
import type { HcType } from '../../platform/healthConnect'
import { HealthCard } from './HealthCard'
import { TrendChart } from './TrendChart'

/** One trend card. A denied type shows its degraded copy and no chart, and its query never runs. */
function TrendCard({
  title,
  type,
  queryKey,
  bucket,
  access,
  nowMs,
  load,
}: {
  title: string
  type: HcType
  queryKey: string
  bucket: TrendBucket
  access: HealthAccess | undefined
  nowMs: number
  load: (bucket: TrendBucket, nowMs: number) => Promise<TrendSeries>
}) {
  const degraded = typeAccessState(access, type)
  const query = useQuery({
    queryKey: ['health', 'trend', queryKey, bucket],
    queryFn: () => load(bucket, nowMs),
    enabled: degraded === null,
  })

  if (degraded) return <HealthCard title={title} state={degraded} emptyText="" />
  if (query.isLoading) return <HealthCard title={title} state={{ kind: 'loading' }} emptyText="" />
  if (query.isError) {
    return <HealthCard title={title} state={{ kind: 'error' }} emptyText="" onRetry={() => void query.refetch()} />
  }
  const series = query.data
  if (!series || series.points.every((p) => p.value === null)) {
    return <HealthCard title={title} state={{ kind: 'empty' }} emptyText="No data for this period." />
  }
  return (
    <DashboardCard eyebrow="Trends" title={title}>
      <p className="product-meta">
        {series.from} to {series.to}
      </p>
      <TrendChart label={title} unit={unitFor(type)} points={series.points} />
    </DashboardCard>
  )
}

function unitFor(type: HcType): string {
  if (type === 'SLEEP_SESSION') return 'min'
  if (type === 'RESTING_HEART_RATE') return 'bpm'
  return 'steps'
}

export default function TrendsPage() {
  const access = useHealthAccess()
  const [bucket, setBucket] = useState<TrendBucket>('week')
  const [nowMs] = useState(() => Date.now())

  return (
    <main className="mobile-page health-page">
      <div className="diary-header">
        <div>
          <p className="sheet-kicker">Health</p>
          <h2>Trends</h2>
          <p className="product-meta">Gaps are days with no data, not zero.</p>
          {isWebReadOnly(access.data) && (
            <p className="product-meta">
              Read-only here. The data comes from the NutriTrack Android app and updates only when that app syncs.
            </p>
          )}
        </div>
        <Link to="/health">Back</Link>
      </div>

      <div role="group" aria-label="Bucket">
        <button
          type="button"
          className="button-secondary"
          aria-pressed={bucket === 'week'}
          onClick={() => setBucket('week')}
        >
          Weekly
        </button>{' '}
        <button
          type="button"
          className="button-secondary"
          aria-pressed={bucket === 'month'}
          onClick={() => setBucket('month')}
        >
          Monthly
        </button>
      </div>
      <p className="product-meta">Weekly covers 12 weeks. Monthly covers up to 3 months for heart rate and up to a year for steps and sleep.</p>

      <TrendCard title="Steps" type="STEPS" queryKey="steps" bucket={bucket} access={access.data} nowMs={nowMs} load={(b, now) => fetchDailyTrend('STEPS', b, now)} />
      <TrendCard title="Sleep" type="SLEEP_SESSION" queryKey="sleep" bucket={bucket} access={access.data} nowMs={nowMs} load={(b, now) => fetchDailyTrend('SLEEP_MIN', b, now)} />
      <TrendCard title="Resting heart rate" type="RESTING_HEART_RATE" queryKey="resting-hr" bucket={bucket} access={access.data} nowMs={nowMs} load={fetchRestingHeartRateTrend} />
    </main>
  )
}
