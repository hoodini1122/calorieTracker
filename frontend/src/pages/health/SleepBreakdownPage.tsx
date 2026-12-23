import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import {
  fetchHealthSyncStatus,
  fetchSleepNightDetail,
  fetchSleepNights,
  type V5VitalMetricId,
} from '../../api/client'
import { SleepStagesChart } from '../../components/health/SleepStagesChart'
import { formatLocalDate, shiftLocalDate } from '../../diary/formatDay'
import { formatSyncLabel } from '../../health/formatLocalTime'
import { formatLocalClock, formatVitalValue, VITAL_META, VITAL_ORDER } from '../../health/sleepChart'
import { useSleepInspection } from '../../health/sleepInspectionContext'
import {
  computePreviousWeekStageMarkers,
  computeSleepSummaryStats,
  formatSecondsHm,
  type SleepStageKey,
} from '../../health/sleepStats'
import { buildOriginState } from '../../navigation/origin'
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

const STAGE_ROWS: Array<{ key: SleepStageKey; label: string; color: string }> = [
  { key: 'AWAKE', label: 'Awake', color: 'var(--v5-stage-awake)' },
  { key: 'REM', label: 'REM', color: 'var(--v5-stage-rem)' },
  { key: 'LIGHT', label: 'Light', color: 'var(--v5-stage-light)' },
  { key: 'DEEP', label: 'Deep', color: 'var(--v5-stage-deep)' },
]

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

function formatLongHm(sec: number): string {
  const mins = Math.max(0, Math.round(sec / 60))
  const h = Math.floor(mins / 60)
  const m = mins % 60
  if (h === 0) return `${m} min`
  return `${h} h ${m} min`
}

export default function SleepBreakdownPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const navigate = useNavigate()
  const today = formatLocalDate()
  const date = searchParams.get('date') || today
  const prevEnd = shiftLocalDate(date, -1)
  const prevStart = shiftLocalDate(date, -7)
  const { metric, toggleMetric } = useSleepInspection()

  function changeDate(nextDate: string) {
    const p = new URLSearchParams(searchParams)
    p.set('date', nextDate)
    setSearchParams(p, { replace: true })
  }

  const detailQuery = useQuery({
    queryKey: ['health', 'v5', 'sleep-detail', date],
    queryFn: () => fetchSleepNightDetail(date),
  })
  const prevNightsQuery = useQuery({
    queryKey: ['health', 'v5', 'sleep-nights', prevStart, prevEnd],
    queryFn: () => fetchSleepNights({ from: prevStart, to: prevEnd }),
  })
  const syncStatusQuery = useQuery({
    queryKey: ['health', 'sync-status'],
    queryFn: () => fetchHealthSyncStatus(),
    retry: false,
  })

  const night = detailQuery.data?.night ?? null
  const stats = night ? computeSleepSummaryStats(night, null) : null
  const markers = prevNightsQuery.data
    ? computePreviousWeekStageMarkers(prevNightsQuery.data)
    : null

  const vitalsByMetric = new Map((detailQuery.data?.vitals ?? []).map((v) => [v.metric, v]))
  const vitalTiles: VitalTileItem<V5VitalMetricId>[] = VITAL_ORDER.map((id) => {
    const meta = VITAL_META[id]
    const avg = vitalsByMetric.get(id)?.avg ?? null
    return {
      key: id,
      label: meta.tileLabel,
      value: formatVitalValue(id, avg),
      unit: id === 'RESPIRATORY_RATE' ? 'brpm' : meta.shortUnit,
      icon: vitalIcon(id),
      color: meta.overlayVar,
      unavailable: avg == null,
    }
  })

  const totalMin = night ? Math.round(night.inBedSec / 60) : 0
  const originState = buildOriginState(`/health/sleep/breakdown?date=${date}`, {
    originDate: date,
  })
  const intervalLabel = night
    ? `${formatLocalClock(night.start, night.startOffsetSec)} – ${formatLocalClock(night.end, night.endOffsetSec)}`
    : null

  return (
    <main className="v5-page v5-domain-sleep">
      <BackHeader
        title="Sleep stages"
        fallbackTo={`/health/sleep?date=${date}`}
        className="v5-back-header--left"
        right={<HeaderDatePill date={date} maxDate={today} onChange={changeDate} />}
      />

      {detailQuery.isLoading && <p>Loading breakdown…</p>}
      {detailQuery.isError && (
        <div role="alert">
          <p className="error">Could not load sleep breakdown.</p>
          <button
            type="button"
            className="btn btn-secondary btn-compact"
            onClick={() => void detailQuery.refetch()}
          >
            Try again
          </button>
        </div>
      )}

      {night && stats && (
        <>
          <SleepStagesChart
            night={night}
            stages={detailQuery.data?.stages ?? []}
            vitals={detailQuery.data?.vitals ?? []}
            movementPoints={detailQuery.data?.movement?.points ?? null}
            title="Sleep timeline"
            headerRight={intervalLabel}
            allowMovementToggle={false}
            height={192}
            movementSyncLabel={formatSyncLabel(syncStatusQuery.data, 'MOVEMENT', today)}
          />

          <section className="v5-card" style={{ marginBottom: '4px' }} aria-label="Stage totals">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '6px' }}>
              <h2 className="v5-sleep-chart-title">Time in each stage</h2>
              <span className="v5-stage-row-meta" data-testid="breakdown-total-min">
                <span className="sr-only">{totalMin} min</span>
                <span aria-hidden="true">{formatLongHm(night.inBedSec)} in bed</span>
              </span>
            </div>
            {!stats.usableStages && (
              <p className="v5-metric-card-sub">
                {night.asleepBasis === 'SESSION'
                  ? 'No stage breakdown recorded for this session.'
                  : 'Partial stage data — stage durations and percentages hidden.'}
              </p>
            )}
            {STAGE_ROWS.map((row) => {
              const sec = night.stageSec[row.key]
              const pct = stats.stagePct?.[row.key] ?? null
              const prevPct = markers?.[row.key] ?? null
              return (
                <div key={row.key} className="v5-stage-row" data-stage-row={row.key}>
                  <div className="v5-stage-row-head">
                    <span style={{ display: 'inline-flex', alignItems: 'center' }}>
                      <span className="v5-stage-swatch" style={{ background: row.color }} />
                      <span className="v5-stage-label-name">{row.label}</span>
                    </span>
                    {stats.usableStages ? (
                      <span style={{ display: 'inline-flex', alignItems: 'baseline', gap: '10px' }}>
                        {pct != null && (
                          <span className="v5-stage-row-meta">{pct.toFixed(1)}%</span>
                        )}
                        <span className="v5-stage-label-name">
                          <span className="sr-only">{formatSecondsHm(sec)}</span>
                          <span aria-hidden="true">{formatLongHm(sec)}</span>
                        </span>
                      </span>
                    ) : (
                      <span className="v5-stage-row-meta">—</span>
                    )}
                  </div>
                  {stats.usableStages && pct != null && (
                    <ProgressBar
                      label={`${row.label} percentage`}
                      value={pct}
                      max={100}
                      color={row.color}
                      height={10}
                      markerValue={prevPct}
                      markerLabel={prevPct != null ? `7-day avg ${prevPct.toFixed(1)}%` : undefined}
                    />
                  )}
                </div>
              )
            })}
            {stats.usableStages && (
              <div className="v5-stage-marker-key">
                <span className="v5-stage-marker-tick" aria-hidden="true" />
                <span>Your previous 7-night average</span>
              </div>
            )}
          </section>

          <div className="v5-sleep-section-head">
            <h2 className="v5-sleep-section-title">Overnight averages</h2>
            <Link
              to={`/health/vitals/overview?mode=overnight&date=${date}`}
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
            onSelect={(key) => {
              toggleMetric(key)
              navigate(`/health/sleep?date=${date}`)
            }}
            ariaLabel="Overlay vital on sleep stages"
            tileHeight={99}
          />
        </>
      )}
    </main>
  )
}
