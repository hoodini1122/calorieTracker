import { useQuery } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { fetchWellnessSummary } from '../../api/client'
import { formatLocalDate } from '../../diary/formatDay'
import { formatMinutesHm } from '../../health/sleepStats'
import { useSleepDebtData } from '../../health/useSleepDebtData'
import {
  BackHeader,
  formatDateRangeLabel,
  HeaderDatePill,
  IconClockAlert,
} from '../../ui/v5'

function formatLongMin(totalMin: number): string {
  const abs = Math.abs(Math.round(totalMin))
  const h = Math.floor(abs / 60)
  const m = abs % 60
  if (h === 0) return `${m} min`
  if (m === 0) return `${h} h`
  return `${h} h ${m} min`
}

function splitMinHm(totalMin: number): { h: number; m: number } {
  const abs = Math.max(0, Math.round(totalMin))
  return { h: Math.floor(abs / 60), m: abs % 60 }
}

function SignedDebtChart({
  nights,
  targetMin,
}: {
  nights: Array<{ wakeDate: string; asleepMin: number | null; deltaMin: number | null }>
  targetMin: number
}) {
  const W = 326
  const H = 188
  const PAD_X = 12
  const MID_Y = 74
  const MAX_UP = 42
  const MAX_DOWN = 56
  const maxAbs = Math.max(
    30,
    ...nights.map((n) => Math.abs(n.deltaMin ?? 0)),
  )
  const colW = (W - PAD_X * 2) / Math.max(1, nights.length)
  const barW = 24
  const targetLabel = targetMin % 60 === 0 ? `${targetMin / 60} h target` : `${formatMinutesHm(targetMin)} target`

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="v5-sleep-svg" role="img" aria-label={`Sleep versus ${targetLabel} for 7 nights`}>
      <line
        x1={4}
        x2={W - 4}
        y1={MID_Y}
        y2={MID_Y}
        stroke="var(--v5-sleep-secondary)"
        strokeWidth={1.2}
        strokeDasharray="3 3"
        opacity={0.6}
      />
      {nights.map((n, i) => {
        const cx = PAD_X + i * colW + colW / 2
        const x = cx - barW / 2
        // deltaMin from sleepStats: target - asleep (>0 means shortfall, <0 means surplus)
        const rawDelta = n.deltaMin ?? 0
        const surplusMin = -rawDelta // >0 above target, <0 below target
        const dayNum = n.wakeDate.slice(8, 10)
        if (n.asleepMin == null) {
          return (
            <text
              key={n.wakeDate}
              x={cx}
              y={H - 8}
              textAnchor="middle"
              fontSize="11"
              fill="var(--v5-sleep-secondary)"
            >
              {dayNum}
            </text>
          )
        }
        const isSurplus = surplusMin >= 0
        const ratio = Math.min(1, Math.abs(surplusMin) / maxAbs)
        const barH = Math.max(6, ratio * (isSurplus ? MAX_UP : MAX_DOWN))
        const y = isSurplus ? MID_Y - barH : MID_Y
        const fill = isSurplus ? 'var(--v5-nutrition-action)' : 'var(--v5-sleep-target-progress)'
        const label = isSurplus ? `+${Math.round(surplusMin)}m` : `−${Math.round(Math.abs(surplusMin))}m`
        const labelY = isSurplus ? y - 7 : y + barH + 13
        return (
          <g key={n.wakeDate} data-debt-date={n.wakeDate}>
            <rect
              x={x}
              y={y}
              width={barW}
              height={barH}
              rx={5}
              fill={fill}
            />
            <text
              x={cx}
              y={labelY}
              textAnchor="middle"
              fontSize="10.5"
              fontWeight="600"
              fill="var(--v5-sleep-secondary)"
            >
              {label}
            </text>
            <text
              x={cx}
              y={H - 8}
              textAnchor="middle"
              fontSize="11"
              fontWeight={i === nights.length - 1 ? '700' : '500'}
              fill={i === nights.length - 1 ? 'var(--v5-sleep-ink)' : 'var(--v5-sleep-secondary)'}
            >
              {dayNum}
            </text>
          </g>
        )
      })}
    </svg>
  )
}

export default function SleepDebtPage() {
  const [searchParams] = useSearchParams()
  const date = searchParams.get('date') || formatLocalDate()

  const wellnessQuery = useQuery({
    queryKey: ['wellness-summary', date],
    queryFn: () => fetchWellnessSummary(date),
  })

  const targetMin: number | null =
    wellnessQuery.isSuccess && wellnessQuery.data?.targets.sleepMin > 0
      ? wellnessQuery.data.targets.sleepMin
      : null

  const { from, nightsQuery, manualLoading, manualError, debt, refetchAll } =
    useSleepDebtData(date, targetMin)

  const rangeLabel = formatDateRangeLabel(from, date)
  const netHm = debt?.debtMin != null ? splitMinHm(debt.debtMin) : null
  const totalSleepHm = debt ? splitMinHm(debt.totalAsleepMin) : null
  const totalTargetHm = debt ? splitMinHm(debt.totalTargetMin) : null
  const shortNights = debt ? debt.nights.filter((n) => (n.deltaMin ?? 0) > 0).length : 0
  const surplusNights = debt ? debt.nights.filter((n) => (n.deltaMin ?? 0) < 0).length : 0

  return (
    <main className="v5-page v5-domain-sleep">
      <BackHeader
        title="Sleep debt"
        fallbackTo={`/health/sleep?date=${date}`}
        className="v5-back-header--left"
        right={<HeaderDatePill date={date} label={rangeLabel} />}
      />

      {(nightsQuery.isLoading || wellnessQuery.isLoading || manualLoading) && (
        <p>Loading 7-night window…</p>
      )}
      {(nightsQuery.isError || manualError || wellnessQuery.isError) && (
        <div role="alert" style={{ marginBottom: '12px' }}>
          <p className="error">
            {wellnessQuery.isError
              ? 'Could not load your sleep goal.'
              : manualError
                ? 'Could not load manual sleep logs.'
                : 'Could not load sleep nights.'}
          </p>
          <button
            type="button"
            className="btn btn-secondary btn-compact"
            onClick={() => {
              refetchAll()
              if (wellnessQuery.isError) void wellnessQuery.refetch()
            }}
          >
            Try again
          </button>
        </div>
      )}

      {debt && (
        <>
          <section className="v5-card" style={{ marginBottom: '12px' }} aria-label="Sleep debt summary">
            <div className="v5-debt-hero-head">
              <span className="v5-debt-hero-label">
                <IconClockAlert />
                Estimated shortfall
              </span>
              <span className="v5-debt-badge">{debt.coveredCount} nights</span>
            </div>

            {debt.status === 'insufficient' ? (
              <>
                <p className="v5-root-title" style={{ marginTop: '6px' }}>
                  Not enough nights
                </p>
                <p className="v5-metric-card-sub">
                  {debt.coveredCount} of 7 nights covered. At least 4 nights are required to estimate sleep debt.
                </p>
              </>
            ) : (
              <>
                <p
                  className="v5-sleep-hero-duration"
                  style={{ color: 'var(--v5-sleep-ink)', marginTop: '4px' }}
                  data-testid="debt-net-value"
                >
                  <span className="sr-only">{formatMinutesHm(debt.debtMin ?? 0)}</span>
                  <span aria-hidden="true">
                    {netHm?.h ?? 0}
                    <span className="v5-sleep-hero-unit">h</span>{' '}
                    {netHm?.m ?? 0}
                    <span className="v5-sleep-hero-unit">min</span>
                  </span>
                </p>
                <p className="v5-metric-card-sub" style={{ marginTop: '4px' }}>
                  below your target of {targetMin != null ? (targetMin % 60 === 0 ? `${targetMin / 60} h` : formatMinutesHm(targetMin)) : '—'} per night
                </p>

                <div className="v5-debt-totals-pair">
                  <div>
                    <span className="v5-metric-card-label">Total sleep</span>
                    <p style={{ margin: '4px 0 0', fontFamily: 'var(--v5-font-display)', fontSize: '20px', fontWeight: 725, display: 'inline-flex', alignItems: 'baseline' }}>
                      {totalSleepHm?.h ?? 0}
                      <span className="v5-sleep-stat-unit">h</span>{' '}
                      {totalSleepHm?.m ?? 0}
                      <span className="v5-sleep-stat-unit">min</span>
                    </p>
                  </div>
                  <div>
                    <span className="v5-metric-card-label">Weekly target</span>
                    <p style={{ margin: '3px 0 0', fontFamily: 'var(--v5-font-display)', fontSize: '20px', fontWeight: 725 }}>
                      {totalTargetHm?.h ?? 0}
                      <span className="v5-sleep-stat-unit">h</span>
                      {totalTargetHm && totalTargetHm.m > 0 ? (
                        <>
                          {totalTargetHm.m}
                          <span className="v5-sleep-stat-unit">min</span>
                        </>
                      ) : null}
                    </p>
                  </div>
                </div>
              </>
            )}
          </section>

          {debt.status !== 'insufficient' && targetMin != null && (
            <>
              <section className="v5-card" style={{ marginBottom: '12px' }} aria-label="Nightly breakdown">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                  <h2 className="v5-sleep-chart-title">Sleep vs target</h2>
                  <span className="v5-sleep-chart-interval">{rangeLabel}</span>
                </div>
                <div className="v5-debt-legend">
                  <span>--- {targetMin % 60 === 0 ? `${targetMin / 60} h` : formatMinutesHm(targetMin)} target</span>
                  <span>
                    <span className="v5-debt-dot" style={{ background: 'var(--v5-sleep-target-progress)' }} />
                    Below
                  </span>
                  <span>
                    <span className="v5-debt-dot" style={{ background: 'var(--v5-nutrition-action)' }} />
                    Above
                  </span>
                </div>
                <SignedDebtChart nights={debt.nights} targetMin={targetMin} />
              </section>

              <section className="v5-card" aria-label="How it adds up">
                <h2 className="v5-sleep-chart-title" style={{ marginBottom: '4px' }}>
                  How it adds up
                </h2>
                <div className="v5-debt-math-row">
                  <span>Shortfall on {shortNights} night{shortNights === 1 ? '' : 's'}</span>
                  <strong>
                    <span className="sr-only">{debt.shortfallMin}</span>
                    {formatLongMin(debt.shortfallMin)}
                  </strong>
                </div>
                <div className="v5-debt-math-row">
                  <span>Extra sleep on {surplusNights} night{surplusNights === 1 ? '' : 's'}</span>
                  <strong>
                    <span className="sr-only">{debt.surplusMin}</span>
                    − {formatLongMin(debt.surplusMin)}
                  </strong>
                </div>
                <div className="v5-debt-math-row">
                  <strong>Remaining debt</strong>
                  <strong>{formatLongMin(debt.debtMin ?? 0)}</strong>
                </div>
                <p className="v5-metric-card-sub" style={{ marginTop: '8px' }}>
                  Extra sleep offsets short nights within the same seven-day window.
                </p>
              </section>
            </>
          )}
        </>
      )}
    </main>
  )
}
