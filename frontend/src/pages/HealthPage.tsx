import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { fetchHealthDaily, fetchLatestVitals, fetchSleep, type HealthSleepSession } from '../api/client'
import { isWebReadOnly, typeAccessState, useHealthAccess } from '../health/useHealthAccess'
import { formatMetric, queryCardState, type CardState } from '../health/healthView'
import { HealthCard } from './health/HealthCard'
import PendingResetNotice from '../health/PendingResetNotice'

function isoDay(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** Today's steps: null (no data) is the empty state, 0 is zero, a number is the number. */
function stepsState(summary: { sum: number } | null | undefined): CardState {
  return formatMetric(summary ? summary.sum : null)
}

/** Last night: no session is "no sleep recorded"; a null duration is empty, never zero. */
function sleepState(sessions: HealthSleepSession[] | undefined): CardState {
  const latest = sessions?.[sessions.length - 1]
  return formatMetric(latest?.durationMinutes ?? null, 'min')
}

export default function HealthPage() {
  const access = useHealthAccess()
  const now = new Date()
  const today = isoDay(now)
  const yesterday = isoDay(new Date(now.getTime() - 24 * 60 * 60 * 1000))

  const stepsQuery = useQuery({
    queryKey: ['health', 'daily', today],
    queryFn: () => fetchHealthDaily({ from: today, to: today, metrics: ['STEPS'] }),
    enabled: typeAccessState(access.data, 'STEPS') === null,
  })
  const sleepQuery = useQuery({
    queryKey: ['health', 'sleep', yesterday, today],
    queryFn: () => fetchSleep({ from: yesterday, to: today }),
    enabled: typeAccessState(access.data, 'SLEEP_SESSION') === null,
  })
  const vitalsQuery = useQuery({
    queryKey: ['health', 'vitals', 'latest'],
    queryFn: fetchLatestVitals,
    enabled: typeAccessState(access.data, 'HEART_RATE') === null,
  })

  const stepsDay = stepsQuery.data?.days[0]?.metrics.STEPS
  const heart = vitalsQuery.data?.find((item) => item.recordType === 'HEART_RATE')

  // Each card has its own query, so one failure degrades only its card.
  const stepsCard = typeAccessState(access.data, 'STEPS') ?? queryCardState(stepsQuery, () => stepsState(stepsDay))
  const sleepCard =
    typeAccessState(access.data, 'SLEEP_SESSION') ?? queryCardState(sleepQuery, () => sleepState(sleepQuery.data))
  const heartCard =
    typeAccessState(access.data, 'HEART_RATE') ??
    queryCardState(vitalsQuery, () => formatMetric(heart?.value ?? null, 'bpm'))

  return (
    <main className="mobile-page health-page">
      <PendingResetNotice />
      <div className="diary-header">
        <div>
          <p className="sheet-kicker">Health</p>
          <h2>Today</h2>
          <p className="product-meta">
            {isWebReadOnly(access.data)
              ? 'Read-only here. The data comes from the NutriTrack Android app on your phone and updates only when that app syncs.'
              : 'Read from Health Connect on this phone and synced to your account.'}
          </p>
        </div>
      </div>

      {access.isLoading && <p>Loading…</p>}
      {access.error && <p className="error">Could not check Health Connect on this phone.</p>}

      <HealthCard title="Steps" state={stepsCard} emptyText="No steps recorded today." onRetry={() => void stepsQuery.refetch()}>
        <p className="product-meta">Day total, from Health Connect's own deduplicated totals.</p>
      </HealthCard>
      <HealthCard title="Sleep" state={sleepCard} emptyText="No sleep recorded for last night." onRetry={() => void sleepQuery.refetch()}>
        <Link to="/health/sleep">Sleep detail</Link>
      </HealthCard>
      <HealthCard title="Heart rate" state={heartCard} emptyText="No heart rate recorded yet." onRetry={() => void vitalsQuery.refetch()}>
        <Link to="/health/vitals">Vitals</Link>
      </HealthCard>

      <p className="product-meta">
        <Link to="/health/trends">Trends</Link> · <Link to="/settings/health">Health Connect and sync settings</Link>
      </p>
    </main>
  )
}
