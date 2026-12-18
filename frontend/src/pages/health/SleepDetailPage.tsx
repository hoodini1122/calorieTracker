import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { fetchSleep } from '../../api/client'
import { formatMetric, type CardState } from '../../health/healthView'
import { typeAccessState, useHealthAccess } from '../../health/useHealthAccess'
import { HealthCard, LOAD_ERROR_COPY } from './HealthCard'

function isoDay(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export default function SleepDetailPage() {
  const access = useHealthAccess()
  const today = new Date()
  const weekAgo = new Date(today.getTime() - 6 * 24 * 60 * 60 * 1000)
  const sleepQuery = useQuery({
    queryKey: ['health', 'sleep', 'week', isoDay(weekAgo), isoDay(today)],
    queryFn: () => fetchSleep({ from: isoDay(weekAgo), to: isoDay(today) }),
    enabled: typeAccessState(access.data, 'SLEEP_SESSION') === null,
  })
  const degraded = typeAccessState(access.data, 'SLEEP_SESSION')

  return (
    <main className="mobile-page health-page">
      <div className="diary-header">
        <div>
          <p className="sheet-kicker">Health</p>
          <h2>Sleep</h2>
          <p className="product-meta">The last seven days.</p>
        </div>
        <Link to="/health">Back</Link>
      </div>

      {degraded && <HealthCard title="Sleep" state={degraded} emptyText="" />}
      {!degraded && sleepQuery.isLoading && <p>Loading…</p>}
      {!degraded && sleepQuery.isError && (
        <>
          <p className="error">{LOAD_ERROR_COPY}</p>
          <p>
            <button type="button" className="button-secondary" onClick={() => void sleepQuery.refetch()}>
              Try again
            </button>
          </p>
        </>
      )}
      {!degraded &&
        sleepQuery.data?.map((session) => {
          const state: CardState = formatMetric(session.durationMinutes, 'min')
          return (
            <HealthCard key={session.id} title={session.localDate} state={state} emptyText="No duration recorded for this night.">
              {session.awakeMinutes !== null && session.awakeMinutes !== undefined && (
                <p className="product-meta">Awake {session.awakeMinutes} min</p>
              )}
            </HealthCard>
          )
        })}
      {!degraded && sleepQuery.isSuccess && sleepQuery.data.length === 0 && (
        <p className="product-meta">No sleep recorded this week.</p>
      )}
    </main>
  )
}
