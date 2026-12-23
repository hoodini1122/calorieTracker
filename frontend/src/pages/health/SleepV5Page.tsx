import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import {
  fetchDiarySleep,
  fetchHealthSyncStatus,
  fetchSleepNightDetail,
  fetchStress,
  fetchWellnessSummary,
  type V5VitalMetricId,
} from '../../api/client'
import sleepDaySvg from '../../assets/sleep/day.svg'
import sleepDarkSvg from '../../assets/sleep/dark.svg'
import { SleepStagesChart } from '../../components/health/SleepStagesChart'
import { formatLocalDate } from '../../diary/formatDay'
import { formatSyncLabel } from '../../health/formatLocalTime'
import {
  formatVitalValue,
  VITAL_META,
  VITAL_ORDER,
} from '../../health/sleepChart'
import { useSleepInspection } from '../../health/sleepInspectionContext'
import {
  computeSleepSummaryStats,
  formatMinutesHm,
  formatSecondsHm,
} from '../../health/sleepStats'
import { longestManualSleepMin, useSleepDebtData } from '../../health/useSleepDebtData'
import { buildOriginState, useRestoreScroll } from '../../navigation/origin'
import { ThemeToggleButton, useTheme } from '../../theme/theme'
import {
  BackHeader,
  HeaderDatePill,
  IconAudioLines,
  IconChevronRight,
  IconDroplets,
  IconHeartFilled,
  IconThermometer,
  IconWind,
  ProgressBar,
  VitalTileRow,
  type VitalTileItem,
} from '../../ui/v5'

function vitalIcon(id: V5VitalMetricId) {
  switch (id) {
    case 'HEART_RATE':
      return <IconHeartFilled />
    case 'OXYGEN_SATURATION':
      return <IconDroplets />
    case 'HRV_RMSSD':
      return <IconAudioLines />
    case 'RESPIRATORY_RATE':
      return <IconWind />
    case 'BODY_TEMPERATURE':
      return <IconThermometer />
  }
}

function vitalSelectedIcon(id: V5VitalMetricId) {
  if (id === 'HEART_RATE') return <IconHeartFilled />
  return vitalIcon(id)
}

function splitHm(totalSec: number): { h: number; m: number } {
  const mins = Math.max(0, Math.round(totalSec / 60))
  return { h: Math.floor(mins / 60), m: mins % 60 }
}

function MiniSleepStressBars({ scores }: { scores: number[] }) {
  const sampled = scores.length > 16
    ? Array.from({ length: 16 }, (_, i) => scores[Math.round((i / 15) * (scores.length - 1))])
    : scores
  const W = 82
  const H = 32
  const gap = 2
  const barW = Math.max(2, (W - gap * (sampled.length - 1)) / Math.max(1, sampled.length))
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
      {sampled.map((v, i) => {
        const bh = Math.max(4, (Math.min(100, Math.max(8, v * 2)) / 100) * H)
        const fill = v > 33 ? 'var(--v5-stress-sleep-moderate)' : 'var(--v5-stress-sleep-low)'
        return (
          <rect
            key={i}
            x={i * (barW + gap)}
            y={H - bh}
            width={barW}
            height={bh}
            rx={1.5}
            fill={fill}
          />
        )
      })}
    </svg>
  )
}

export default function SleepV5Page() {
  const [searchParams, setSearchParams] = useSearchParams()
  const today = formatLocalDate()
  const [selectedDate, setSelectedDate] = useState(() => searchParams.get('date') || today)
  const { theme } = useTheme()
  const { metric, toggleMetric, clampInspectedToDomain } = useSleepInspection()
  useRestoreScroll(`/health/sleep?date=${selectedDate}`)

  const detailQuery = useQuery({
    queryKey: ['health', 'v5', 'sleep-detail', selectedDate],
    queryFn: () => fetchSleepNightDetail(selectedDate),
  })
  const wellnessQuery = useQuery({
    queryKey: ['wellness-summary', selectedDate],
    queryFn: () => fetchWellnessSummary(selectedDate),
  })
  const stressQuery = useQuery({
    queryKey: ['health', 'v5', 'stress', selectedDate],
    queryFn: () => fetchStress({ date: selectedDate }),
    retry: false,
  })
  const syncStatusQuery = useQuery({
    queryKey: ['health', 'sync-status'],
    queryFn: () => fetchHealthSyncStatus(),
    retry: false,
  })

  const targetMin: number | null =
    wellnessQuery.isSuccess && wellnessQuery.data?.targets.sleepMin > 0
      ? wellnessQuery.data.targets.sleepMin
      : null

  const debtData = useSleepDebtData(selectedDate, targetMin)

  const night = detailQuery.data?.night ?? null
  const manualTodayQuery = useQuery({
    queryKey: ['sleep-logs', selectedDate],
    queryFn: () => fetchDiarySleep(selectedDate),
    enabled: detailQuery.isSuccess && !night,
  })
  const manualTodayMin = !night ? longestManualSleepMin(manualTodayQuery.data) : null

  useEffect(() => {
    if (night) {
      clampInspectedToDomain(night.start, night.end)
    }
  }, [night?.start, night?.end, selectedDate, clampInspectedToDomain])

  function changeDate(nextDate: string) {
    setSelectedDate(nextDate)
    const next = new URLSearchParams(searchParams)
    next.set('date', nextDate)
    setSearchParams(next, { replace: true })
  }

  const stats = night ? computeSleepSummaryStats(night, targetMin) : null
  const debt = debtData.debt
  const vitalsByMetric = new Map(
    (detailQuery.data?.vitals ?? []).map((v) => [v.metric, v]),
  )

  const vitalTiles: VitalTileItem<V5VitalMetricId>[] = VITAL_ORDER.map((id) => {
    const meta = VITAL_META[id]
    const series = vitalsByMetric.get(id)
    const avg = series?.avg ?? null
    const syncNote = avg == null ? formatSyncLabel(syncStatusQuery.data, id, today) : null
    return {
      key: id,
      label: meta.tileLabel,
      value: formatVitalValue(id, avg),
      unit: id === 'RESPIRATORY_RATE' ? 'brpm' : meta.shortUnit,
      icon: vitalIcon(id),
      selectedIcon: vitalSelectedIcon(id),
      color: meta.overlayVar,
      unavailable: avg == null,
      ariaLabel: syncNote ? `${meta.tileLabel}: unavailable (${syncNote})` : undefined,
    }
  })

  const movementSyncLabel = formatSyncLabel(syncStatusQuery.data, 'MOVEMENT', today)
  const originState = buildOriginState(`/health/sleep?date=${selectedDate}`, {
    originDate: selectedDate,
  })
  const heroBg = theme === 'dark' ? sleepDarkSvg : sleepDaySvg
  const skyClass = theme === 'dark' ? 'v5-sleep-hero-sky--dark' : 'v5-sleep-hero-sky--day'
  const asleepHm = stats ? splitHm(stats.asleepSec) : null
  const inBedHm = stats ? splitHm(stats.inBedSec) : null
  const debtHm = debt?.debtMin != null ? splitHm(debt.debtMin * 60) : null
  const sleepStress = stressQuery.data?.duringSleep ?? null
  const sleepStressBars = sleepStress?.slots?.map((s) => s.score) ?? []

  return (
    <main className="v5-page v5-domain-sleep">
      <BackHeader
        title="Sleep"
        fallbackTo="/health"
        className="v5-back-header--sleep"
        right={
          <>
            <ThemeToggleButton />
            <HeaderDatePill date={selectedDate} maxDate={today} onChange={changeDate} />
          </>
        }
      />

      {detailQuery.isLoading && <p>Loading sleep…</p>}
      {detailQuery.isError && (
        <div role="alert" style={{ marginBottom: '12px' }}>
          <p className="error">Could not load sleep data from the server.</p>
          <button
            type="button"
            className="btn btn-secondary btn-compact"
            onClick={() => void detailQuery.refetch()}
          >
            Try again
          </button>
        </div>
      )}

      {wellnessQuery.isError && (
        <div role="alert" style={{ marginBottom: '12px' }}>
          <p className="error">Could not load your sleep goal.</p>
          <button
            type="button"
            className="btn btn-secondary btn-compact"
            onClick={() => void wellnessQuery.refetch()}
          >
            Retry goal
          </button>
        </div>
      )}

      {detailQuery.data && !night && manualTodayMin != null && (
        <section className="v5-sleep-hero-card" aria-label="Manual sleep summary">
          <div className={`v5-sleep-hero-sky ${skyClass}`} style={{ backgroundImage: `url(${heroBg})` }}>
            <div>
              <p className="v5-sleep-hero-eyebrow">Manual log</p>
              <p className="v5-sleep-hero-duration" data-testid="sleep-asleep-duration">
                {formatMinutesHm(manualTodayMin)}
              </p>
              <p className="v5-sleep-hero-target">
                {targetMin != null ? `of ${formatMinutesHm(targetMin)} target` : 'Goal unavailable'}
              </p>
            </div>
          </div>
          <div style={{ padding: '10px 16px', fontSize: '12.5px', color: 'var(--v5-sleep-secondary)' }}>
            No sleep stages, efficiency, or vitals overlay for a manual log.
          </div>
        </section>
      )}

      {detailQuery.data && !night && manualTodayMin == null && !manualTodayQuery.isLoading && (
        <section className="v5-card">
          <h2 className="v5-section-title">No sleep recorded</h2>
          <p className="v5-metric-card-sub">
            {manualTodayQuery.isError
              ? 'Could not load manual sleep logs.'
              : `No sleep session was found for ${selectedDate}.`}
          </p>
          {manualTodayQuery.isError && (
            <button
              type="button"
              className="btn btn-secondary btn-compact"
              onClick={() => void manualTodayQuery.refetch()}
            >
              Try again
            </button>
          )}
        </section>
      )}

      {night && stats && asleepHm && inBedHm && (
        <>
          <section className="v5-sleep-hero-card" aria-label="Sleep summary">
            <div
              className={`v5-sleep-hero-sky ${skyClass}`}
              style={{ backgroundImage: `url(${heroBg})` }}
            >
              <div>
                <p className="v5-sleep-hero-eyebrow">Time asleep</p>
                <p className="v5-sleep-hero-duration" data-testid="sleep-asleep-duration">
                  <span className="sr-only">{formatSecondsHm(stats.asleepSec)}</span>
                  <span aria-hidden="true">
                    {asleepHm.h}
                    <span className="v5-sleep-hero-unit">h</span>
                    {asleepHm.m}
                    <span className="v5-sleep-hero-unit">min</span>
                  </span>
                </p>
                <p className="v5-sleep-hero-target">
                  {targetMin != null
                    ? `of ${targetMin % 60 === 0 ? `${targetMin / 60} h` : formatMinutesHm(targetMin)} target`
                    : 'Goal unavailable'}
                </p>
              </div>
              {stats.targetSec != null && (
                <div className="v5-sleep-hero-progress">
                  <ProgressBar
                    label="Sleep goal progress"
                    value={stats.asleepSec}
                    max={stats.targetSec}
                    color="var(--v5-sleep-target-progress)"
                    height={5}
                  />
                </div>
              )}
            </div>

            <div className="v5-sleep-hero-stats">
              <div className="v5-sleep-hero-stat">
                <span>Time in bed</span>
                <strong data-testid="sleep-in-bed">
                  <span className="sr-only">{formatSecondsHm(stats.inBedSec)} in bed</span>
                  <span aria-hidden="true">
                    {inBedHm.h}
                    <span className="v5-sleep-stat-unit">h</span>
                    {inBedHm.m}
                    <span className="v5-sleep-stat-unit">min</span>
                  </span>
                </strong>
              </div>
              <div className="v5-sleep-hero-stat">
                <span>Efficiency</span>
                <strong data-testid="sleep-efficiency">
                  {stats.efficiencyPct != null ? (
                    <>
                      {stats.efficiencyPct.toFixed(1)}
                      <span className="v5-sleep-stat-unit">%</span>
                    </>
                  ) : (
                    'Partial'
                  )}
                </strong>
              </div>
              <Link
                to={`/health/sleep/debt?date=${selectedDate}`}
                state={originState}
                className="v5-sleep-hero-stat"
              >
                <span>
                  7-day debt
                  <IconChevronRight className="v5-header-date-chev" />
                </span>
                <strong data-testid="sleep-debt-summary">
                  {debtHm ? (
                    <>
                      <span className="sr-only">{formatMinutesHm(debt!.debtMin!)}</span>
                      <span aria-hidden="true">
                        {debtHm.h}
                        <span className="v5-sleep-stat-unit">h</span>
                        {debtHm.m}
                        <span className="v5-sleep-stat-unit">min</span>
                      </span>
                    </>
                  ) : (
                    '—'
                  )}
                </strong>
              </Link>
            </div>
          </section>

          <SleepStagesChart
            night={night}
            stages={detailQuery.data?.stages ?? []}
            vitals={detailQuery.data?.vitals ?? []}
            movementPoints={detailQuery.data?.movement?.points ?? null}
            movementSyncLabel={movementSyncLabel}
            breakdownTo={`/health/sleep/breakdown?date=${selectedDate}`}
            breakdownState={originState}
          />

          <div className="v5-sleep-section-head">
            <h2 className="v5-sleep-section-title">Overnight averages</h2>
            <Link
              to={`/health/vitals/overview?mode=overnight&date=${selectedDate}`}
              state={originState}
              className="v5-sleep-link-inline"
            >
              All vitals
              <IconChevronRight />
            </Link>
          </div>

          <VitalTileRow
            items={vitalTiles}
            selectedKey={metric}
            onSelect={(key) => toggleMetric(key)}
            ariaLabel="Overnight vitals"
            tileHeight={99}
          />

          <Link
            to={`/health/stress?mode=sleep&date=${selectedDate}`}
            state={originState}
            className="v5-stress-spark-row"
            data-testid="sleep-stress-summary-link"
          >
            <div className="v5-stress-spark-copy">
              <strong>Sleep stress</strong>
              <span>
                {sleepStress?.status === 'OK'
                  ? 'Overnight average'
                  : sleepStress
                    ? 'Unavailable'
                    : 'Overnight estimate'}
              </span>
            </div>
            <div className="v5-stress-spark-right">
              {sleepStressBars.length > 0 && <MiniSleepStressBars scores={sleepStressBars} />}
              <div className="v5-stress-spark-score">
                {sleepStress?.status === 'OK' && sleepStress.average != null
                  ? sleepStress.average
                  : '—'}
                {sleepStress?.status === 'OK' && sleepStress.average != null && <span>/ 100</span>}
              </div>
              <IconChevronRight className="v5-header-date-chev" />
            </div>
          </Link>
        </>
      )}
    </main>
  )
}
