import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  fetchHealthSyncStatus,
  fetchSleepNightDetail,
  fetchVitals,
  fetchVitalsOverview,
  type V5VitalMetricId,
  type V5VitalOverviewMetric,
} from '../../api/client'
import { formatLocalDate } from '../../diary/formatDay'
import { formatLocalTimestamp, formatSyncLabel } from '../../health/formatLocalTime'
import {
  formatLocalClock,
  formatVitalValue,
  resolveVitalFromSlug,
  VITAL_META,
  VITAL_ORDER,
} from '../../health/sleepChart'
import { useSleepInspection } from '../../health/sleepInspectionContext'
import {
  BackHeader,
  formatDateRangeLabel,
  HeaderDatePill,
  IconArrowLeft,
  IconArrowRight,
  IconAudioLines,
  IconChevronRight,
  IconDroplets,
  IconHeartFilled,
  IconHeartPulse,
  IconLayers,
  IconMoonOutline,
  IconRefreshCw,
  IconThermometer,
  IconTrendingUp,
  IconWind,
  ListGroup,
  ListRow,
  SegmentedSelector,
  VitalTileRow,
  type VitalTileItem,
} from '../../ui/v5'

type VitalsMode = 'latest' | 'overnight'

function vitalTileIcon(id: V5VitalMetricId) {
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

function vitalDetailIcon(id: V5VitalMetricId) {
  switch (id) {
    case 'HEART_RATE':
      return <IconHeartPulse />
    case 'HRV_RMSSD':
      return <IconAudioLines />
    default:
      return vitalTileIcon(id)
  }
}

function detailTitleForMetric(id: V5VitalMetricId): string {
  return id === 'HRV_RMSSD' ? 'HRV' : VITAL_META[id].fullName
}

function detailUnitLabel(id: V5VitalMetricId): string {
  return id === 'RESPIRATORY_RATE' ? 'breaths/min' : VITAL_META[id].shortUnit
}

function detailSubtitleForMetric(
  id: V5VitalMetricId,
  restingHr: number | null | undefined,
): string {
  switch (id) {
    case 'HEART_RATE':
      return restingHr != null ? `Resting heart rate · ${Math.round(restingHr)} bpm` : 'Heart rate'
    case 'HRV_RMSSD':
      return 'Heart rate variability (RMSSD)'
    case 'OXYGEN_SATURATION':
      return 'Oxygen saturation (SpO₂)'
    case 'RESPIRATORY_RATE':
      return 'Breaths per minute'
    case 'BODY_TEMPERATURE':
      return 'Body temperature'
  }
}

/** Rounded weekly Y-axis guides matching v5 reference boards; expands cleanly for real outliers. */
function weeklyGuidesFor(
  metric: V5VitalMetricId,
  rawMin: number,
  rawMax: number,
): number[] {
  const presets: Record<V5VitalMetricId, number[]> = {
    HEART_RATE: [45, 55, 65, 75],
    HRV_RMSSD: [45, 55, 65, 75],
    OXYGEN_SATURATION: [94, 96, 98, 100],
    RESPIRATORY_RATE: [12.5, 13.5, 14.5, 15.5],
    BODY_TEMPERATURE: [36.0, 36.3, 36.6, 36.9],
  }
  const preset = presets[metric]
  if (rawMin >= preset[0] && rawMax <= preset[preset.length - 1]) {
    return preset
  }
  const span = Math.max(0.1, rawMax - rawMin)
  const min = rawMin - span * 0.15
  const max = rawMax + span * 0.15
  return [0, 1 / 3, 2 / 3, 1].map((r) => min + r * (max - min))
}

/** Compute rounded interior clock ticks by elapsed time (e.g. 23:06, 01:00, 03:00, 05:00, 07:04). */
function elapsedClockTicks(
  startMs: number,
  endMs: number,
  offsetSec: number | null | undefined,
  plotLeft: number,
  plotRight: number,
): Array<{ x: number; label: string; anchor: 'start' | 'middle' | 'end' }> {
  const spanMs = Math.max(1, endMs - startMs)
  const innerW = plotRight - plotLeft
  const out: Array<{ x: number; label: string; anchor: 'start' | 'middle' | 'end' }> = [
    { x: plotLeft, label: formatLocalClock(new Date(startMs).toISOString(), offsetSec), anchor: 'start' },
  ]
  const offsetMs = (offsetSec ?? 0) * 1000
  const hourMs = 3600 * 1000
  const firstLocal = startMs + offsetMs
  const endLocal = endMs + offsetMs
  const spanHours = spanMs / hourMs
  const stepMs = spanHours <= 3.5 ? hourMs : 2 * hourMs
  const minEdgeStartMs = spanHours <= 3.5 ? 25 * 60 * 1000 : 90 * 60 * 1000
  const minEdgeEndMs = spanHours <= 3.5 ? 25 * 60 * 1000 : 75 * 60 * 1000
  let tickLocal = Math.ceil((firstLocal + minEdgeStartMs) / hourMs) * hourMs
  while (tickLocal < endLocal - minEdgeEndMs) {
    const tickUtc = tickLocal - offsetMs
    out.push({
      x: plotLeft + ((tickUtc - startMs) / spanMs) * innerW,
      label: formatLocalClock(new Date(tickUtc).toISOString(), offsetSec),
      anchor: 'middle',
    })
    tickLocal += stepMs
  }
  out.push({
    x: plotRight,
    label: formatLocalClock(new Date(endMs).toISOString(), offsetSec),
    anchor: 'end',
  })
  return out
}

function AreaTraceSvg({
  points,
  color,
  avgValue,
  ariaLabel,
  height = 158,
  gradId,
  decimals = 0,
  showDots = true,
  filledDots = false,
  showLeftAxis = true,
  customTicks,
  offsetSec,
  startIso,
  endIso,
}: {
  points: Array<{ tMs: number; v: number }>
  color: string
  avgValue?: number | null
  ariaLabel: string
  height?: number
  gradId: string
  decimals?: number
  showDots?: boolean
  filledDots?: boolean
  showLeftAxis?: boolean
  customTicks?: number[]
  offsetSec?: number | null
  startIso?: string
  endIso?: string
}) {
  if (points.length === 0) {
    return <p className="v5-metric-card-sub">No readings available for this window.</p>
  }
  const values = points.map((p) => p.v)
  const rawMin = Math.min(...values)
  const rawMax = Math.max(...values)

  let yTicks: number[]
  if (customTicks && rawMin >= customTicks[0] && rawMax <= customTicks[customTicks.length - 1]) {
    yTicks = customTicks
  } else {
    const pad = rawMax === rawMin ? (decimals > 0 ? 0.4 : 2) : (rawMax - rawMin) * 0.18
    const min = rawMin - pad
    const max = rawMax + pad
    yTicks = [max, (min + max) / 2, min]
  }
  const min = Math.min(...yTicks)
  const max = Math.max(...yTicks)
  const span = Math.max(0.01, max - min)

  const startMs = startIso ? Date.parse(startIso) : points[0].tMs
  const endMs = endIso ? Date.parse(endIso) : points[points.length - 1].tMs
  const spanMs = Math.max(1, endMs - startMs)

  const W = 326
  const H = height
  const PAD_L = showLeftAxis ? 32 : 6
  const PAD_R = 6
  const PAD_T = 10
  const PAD_B = 24
  const innerW = W - PAD_L - PAD_R
  const innerH = H - PAD_T - PAD_B
  const xForMs = (ms: number) => PAD_L + Math.max(0, Math.min(1, (ms - startMs) / spanMs)) * innerW
  const yFor = (v: number) => PAD_T + innerH - ((v - min) / span) * innerH

  const linePath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xForMs(p.tMs).toFixed(1)} ${yFor(p.v).toFixed(1)}`)
    .join(' ')
  const areaPath =
    points.length > 1
      ? `${linePath} L ${xForMs(points[points.length - 1].tMs).toFixed(1)} ${(PAD_T + innerH).toFixed(1)} L ${xForMs(points[0].tMs).toFixed(1)} ${(PAD_T + innerH).toFixed(1)} Z`
      : ''

  const fmtTick = (v: number) => (decimals > 0 ? v.toFixed(1) : String(Math.round(v)))
  const xTicks = elapsedClockTicks(startMs, endMs, offsetSec, PAD_L, W - PAD_R)

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="v5-sleep-svg" role="img" aria-label={ariaLabel}>
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.24" />
          <stop offset="100%" stopColor={color} stopOpacity="0.01" />
        </linearGradient>
      </defs>
      {showLeftAxis &&
        yTicks.map((t, idx) => (
          <g key={idx}>
            <line
              x1={PAD_L}
              x2={W - PAD_R}
              y1={yFor(t)}
              y2={yFor(t)}
              stroke="var(--v5-divider)"
              strokeDasharray="2 3"
            />
            <text x={PAD_L - 6} y={yFor(t) + 3.5} textAnchor="end" fontSize="10.5" fill="var(--v5-secondary)">
              {fmtTick(t)}
            </text>
          </g>
        ))}
      {avgValue != null && (
        <line
          x1={PAD_L}
          x2={W - PAD_R}
          y1={yFor(avgValue)}
          y2={yFor(avgValue)}
          stroke="var(--v5-secondary)"
          strokeWidth={1.1}
          strokeDasharray="3 3"
          opacity={0.7}
        />
      )}
      {areaPath && <path d={areaPath} fill={`url(#${gradId})`} />}
      {points.length > 1 && (
        <path
          d={linePath}
          fill="none"
          stroke={color}
          strokeWidth={2.3}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
      {showDots &&
        points.map((p, i) => (
          <circle
            key={i}
            cx={xForMs(p.tMs)}
            cy={yFor(p.v)}
            r={i === points.length - 1 ? 4 : filledDots ? 2.6 : 2.3}
            fill={filledDots || i === points.length - 1 ? color : 'var(--v5-card)'}
            stroke={filledDots && i !== points.length - 1 ? 'var(--v5-card)' : color}
            strokeWidth={filledDots && i !== points.length - 1 ? 1.1 : i === points.length - 1 ? 0 : 1.6}
          />
        ))}
      {xTicks.map((t, i) => (
        <text
          key={`${t.label}-${i}`}
          x={t.x}
          y={H - 5}
          textAnchor={t.anchor}
          fontSize="10.5"
          fill="var(--v5-secondary)"
        >
          {t.label}
        </text>
      ))}
    </svg>
  )
}

function SevenDayDualTrendSvg({ metricData }: { metricData: V5VitalOverviewMetric }) {
  const days = metricData.days
  const meta = VITAL_META[metricData.metric]
  const morningVals = days.map((d) => d.morning?.v ?? null)
  const sleepVals = days.map((d) => d.sleep?.avg ?? null)
  const allVals = [...morningVals, ...sleepVals].filter((v): v is number => v != null && Number.isFinite(v))

  if (allVals.length === 0) {
    return <p className="v5-metric-card-sub">No 7-day readings available.</p>
  }

  const guides = weeklyGuidesFor(metricData.metric, Math.min(...allVals), Math.max(...allVals))
  const min = guides[0]
  const max = guides[guides.length - 1]
  const span = Math.max(0.01, max - min)

  const W = 326
  const H = 166
  const PAD_L = 36
  const PAD_R = 10
  const PAD_T = 12
  const PAD_B = 24
  const innerW = W - PAD_L - PAD_R
  const innerH = H - PAD_T - PAD_B
  const xFor = (i: number) =>
    days.length <= 1 ? PAD_L + innerW / 2 : PAD_L + (i / (days.length - 1)) * innerW
  const yFor = (v: number) => PAD_T + innerH - ((v - min) / span) * innerH

  const buildPath = (vals: Array<number | null>) => {
    const parts: string[] = []
    let penDown = false
    vals.forEach((v, i) => {
      if (v == null) {
        penDown = false
        return
      }
      parts.push(`${penDown ? 'L' : 'M'} ${xFor(i).toFixed(1)} ${yFor(v).toFixed(1)}`)
      penDown = true
    })
    return parts.join(' ')
  }

  const fmt = (v: number) => (meta.decimals > 0 || metricData.metric === 'BODY_TEMPERATURE' || metricData.metric === 'RESPIRATORY_RATE' ? v.toFixed(1) : String(Math.round(v)))
  const sleepCompareColor = '#8A7EA8'

  return (
    <div>
      <div style={{ display: 'flex', gap: '18px', fontSize: '12px', fontWeight: 500, color: 'var(--v5-ink)', marginBottom: '10px' }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
          <span style={{ width: '16px', height: '2.4px', background: meta.vitalVar, display: 'inline-block', position: 'relative' }}>
            <span style={{ position: 'absolute', left: '4.5px', top: '-2.6px', width: '7.5px', height: '7.5px', borderRadius: '50%', background: meta.vitalVar }} />
          </span>
          Morning reading
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: 'var(--v5-secondary)' }}>
          <span style={{ width: '16px', borderTop: `2px dashed ${sleepCompareColor}`, display: 'inline-block', position: 'relative' }}>
            <span style={{ position: 'absolute', left: '4.5px', top: '-4.8px', width: '7.5px', height: '7.5px', borderRadius: '50%', background: 'var(--v5-card)', border: `1.8px solid ${sleepCompareColor}` }} />
          </span>
          Sleep average
        </span>
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="v5-sleep-svg"
        role="img"
        aria-label={`${meta.fullName} 7-day trend comparing morning and overnight averages`}
      >
        {guides.map((g, i) => (
          <g key={i}>
            <line
              x1={PAD_L}
              x2={W - PAD_R}
              y1={yFor(g)}
              y2={yFor(g)}
              stroke="var(--v5-divider)"
              strokeDasharray="2 3"
            />
            <text x={PAD_L - 6} y={yFor(g) + 3.5} textAnchor="end" fontSize="10.5" fontWeight="500" fill="var(--v5-secondary)">
              {fmt(g)}
            </text>
          </g>
        ))}
        <path
          d={buildPath(morningVals)}
          fill="none"
          stroke={meta.vitalVar}
          strokeWidth={2.4}
          strokeLinecap="round"
          data-testid="trend-morning-line"
        />
        <path
          d={buildPath(sleepVals)}
          fill="none"
          stroke={sleepCompareColor}
          strokeWidth={2}
          strokeDasharray="5 4"
          strokeLinecap="round"
          data-testid="trend-sleep-line"
        />
        {morningVals.map((v, i) =>
          v != null ? (
            <circle
              key={`m-${i}`}
              cx={xFor(i)}
              cy={yFor(v)}
              r={i === days.length - 1 ? 4.4 : 3.1}
              fill={meta.vitalVar}
              stroke="var(--v5-card)"
              strokeWidth={1.3}
            />
          ) : null,
        )}
        {sleepVals.map((v, i) =>
          v != null ? (
            <circle
              key={`s-${i}`}
              cx={xFor(i)}
              cy={yFor(v)}
              r={i === days.length - 1 ? 4.4 : 3.2}
              fill="var(--v5-card)"
              stroke={sleepCompareColor}
              strokeWidth={1.9}
            />
          ) : null,
        )}
        {days.map((d, i) => (
          <text
            key={d.date}
            x={xFor(i)}
            y={H - 5}
            textAnchor="middle"
            fontSize="11"
            fontWeight={i === days.length - 1 ? '700' : '500'}
            fill={i === days.length - 1 ? 'var(--v5-ink)' : 'var(--v5-secondary)'}
          >
            {d.date.slice(8, 10)}
          </text>
        ))}
      </svg>
    </div>
  )
}

export default function VitalsOverviewPage() {
  const { metric: metricSlug } = useParams()
  const [searchParams, setSearchParams] = useSearchParams()
  const navigate = useNavigate()
  const { selectMetric } = useSleepInspection()
  const today = formatLocalDate()

  const isDetailRoute = Boolean(metricSlug)
  const initialMetric: V5VitalMetricId =
    resolveVitalFromSlug(metricSlug) ??
    resolveVitalFromSlug(searchParams.get('metric') ?? undefined) ??
    'HEART_RATE'
  const initialMode: VitalsMode = searchParams.get('mode') === 'overnight' ? 'overnight' : 'latest'

  const [selectedMetric, setSelectedMetric] = useState<V5VitalMetricId>(initialMetric)
  const [mode, setMode] = useState<VitalsMode>(initialMode)
  const [date, setDate] = useState(() => searchParams.get('date') || today)

  const overviewQuery = useQuery({
    queryKey: ['health', 'v5', 'vitals-overview', date],
    queryFn: () => fetchVitalsOverview({ date, days: 7 }),
  })
  const nightDetailQuery = useQuery({
    queryKey: ['health', 'v5', 'sleep-detail', date],
    queryFn: () => fetchSleepNightDetail(date),
    retry: false,
  })
  const daytimeSeriesQuery = useQuery({
    queryKey: ['health', 'vitals', 'intraday', selectedMetric, date],
    queryFn: () => fetchVitals({ type: selectedMetric, from: date, to: date }),
    enabled: !isDetailRoute && mode === 'latest',
    retry: false,
  })
  const syncStatusQuery = useQuery({
    queryKey: ['health', 'sync-status'],
    queryFn: () => fetchHealthSyncStatus(),
    retry: false,
  })

  function changeMode(next: VitalsMode) {
    setMode(next)
    const p = new URLSearchParams(searchParams)
    p.set('mode', next)
    setSearchParams(p, { replace: true })
  }

  function changeDate(nextDate: string) {
    setDate(nextDate)
    const p = new URLSearchParams(searchParams)
    p.set('date', nextDate)
    setSearchParams(p, { replace: true })
  }

  const metricsById = new Map(
    (overviewQuery.data?.metrics ?? []).map((m) => [m.metric, m]),
  )
  const activeMetricData = metricsById.get(selectedMetric) ?? null
  const activeMeta = VITAL_META[selectedMetric]
  const night = nightDetailQuery.data?.night ?? null
  const sleepVital = nightDetailQuery.data?.vitals.find((v) => v.metric === selectedMetric) ?? null
  const todayEntry = activeMetricData?.days.find((d) => d.date === date) ?? null
  const rangeLabel = activeMetricData && activeMetricData.days.length > 0
    ? formatDateRangeLabel(activeMetricData.days[0].date, activeMetricData.days[activeMetricData.days.length - 1].date)
    : date

  // --- Dedicated single-vital detail screen (s47–s51) ---
  if (isDetailRoute) {
    const latest = activeMetricData?.latest ?? null
    const latestTime = latest?.t ? formatLocalTimestamp(latest.t, today).replace(/^Today,?\s*/i, '') : null
    const nightPoints = (sleepVital?.samples ?? []).map((s) => ({ tMs: Date.parse(s.t), v: s.v }))
    const unitLabel = detailUnitLabel(selectedMetric)

    return (
      <main className="v5-page v5-domain-health">
        <BackHeader
          title={detailTitleForMetric(selectedMetric)}
          fallbackTo="/health/vitals/overview"
          className="v5-back-header--left"
          right={<HeaderDatePill date={date} maxDate={today} onChange={changeDate} />}
        />

        {overviewQuery.isLoading && <p>Loading vital…</p>}
        {overviewQuery.isError && <p className="error">Could not load vitals.</p>}

        {overviewQuery.data && (
          <>
            <section className="v5-card" style={{ marginBottom: '12px' }} aria-label="Latest reading">
              <div className="v5-vital-latest-card">
                <div className="v5-vital-latest-left">
                  <span
                    className="v5-vital-icon-badge"
                    style={{
                      color: activeMeta.vitalVar,
                      background: `color-mix(in srgb, ${activeMeta.vitalVar} 14%, transparent)`,
                    }}
                    aria-hidden="true"
                  >
                    {vitalDetailIcon(selectedMetric)}
                  </span>
                  <div>
                    <span className="v5-metric-card-label">Latest reading</span>
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: '5px', marginTop: '2px' }}>
                      <strong
                        style={{
                          fontFamily: 'var(--v5-font-display)',
                          fontSize: '32px',
                          fontWeight: 750,
                          lineHeight: 1.05,
                          letterSpacing: '-1.2px',
                        }}
                        data-testid="vitals-selected-value"
                      >
                        {formatVitalValue(selectedMetric, latest?.v)}
                      </strong>
                      <span
                        style={{
                          fontSize: selectedMetric === 'RESPIRATORY_RATE' ? '13px' : '15px',
                          color: 'var(--v5-secondary)',
                          fontWeight: 550,
                        }}
                      >
                        {unitLabel}
                      </span>
                    </div>
                  </div>
                </div>
                {latestTime && (
                  <span
                    className="v5-vital-time-pill"
                    style={{
                      color: activeMeta.vitalVar,
                      background: `color-mix(in srgb, ${activeMeta.vitalVar} 12%, transparent)`,
                    }}
                  >
                    {latestTime}
                  </span>
                )}
              </div>
              <p className="v5-metric-card-sub" style={{ marginTop: '10px' }}>
                {detailSubtitleForMetric(selectedMetric, overviewQuery.data.restingHeartRate?.v)}
              </p>
            </section>

            {activeMetricData && (
              <section className="v5-card" style={{ marginBottom: '12px' }} aria-label="7-day trend">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '6px' }}>
                  <h2 className="v5-sleep-chart-title">
                    7-day trend
                    <span className="v5-sleep-chart-unit" style={{ color: 'var(--v5-secondary)' }}>
                      {unitLabel}
                    </span>
                  </h2>
                  <span className="v5-sleep-chart-interval">{rangeLabel}</span>
                </div>
                <SevenDayDualTrendSvg metricData={activeMetricData} />
              </section>
            )}

            <section className="v5-card" style={{ marginBottom: '6px' }} aria-label="Last night">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h2 className="v5-sleep-chart-title">
                  <span style={{ color: 'var(--v5-sleep-action)', display: 'inline-flex' }}>
                    <IconMoonOutline />
                  </span>
                  Last night
                  <span className="v5-sleep-chart-unit" style={{ color: 'var(--v5-secondary)' }}>
                    {unitLabel}
                  </span>
                </h2>
                <Link
                  to={`/health/vitals/overview?mode=overnight&metric=${activeMeta.slug}&date=${date}`}
                  className="v5-sleep-link-inline"
                  style={{ color: 'var(--v5-secondary)' }}
                >
                  Sleep averages
                  <IconChevronRight />
                </Link>
              </div>
              <div className="v5-vital-stats-triple v5-vital-stats-triple--no-top">
                <div>
                  <span>Average</span>
                  <strong>{formatVitalValue(selectedMetric, sleepVital?.avg ?? todayEntry?.sleep?.avg)}</strong>
                </div>
                <div>
                  <span>Lowest</span>
                  <strong>{formatVitalValue(selectedMetric, sleepVital?.min ?? todayEntry?.sleep?.min)}</strong>
                </div>
                <div>
                  <span>Highest</span>
                  <strong>{formatVitalValue(selectedMetric, sleepVital?.max ?? todayEntry?.sleep?.max)}</strong>
                </div>
              </div>
              <div style={{ marginTop: '10px' }}>
                <AreaTraceSvg
                  points={nightPoints}
                  color={activeMeta.vitalVar}
                  avgValue={sleepVital?.avg}
                  ariaLabel={`${activeMeta.fullName} overnight trace`}
                  height={120}
                  gradId={`detail-night-${selectedMetric}`}
                  decimals={activeMeta.decimals}
                  showDots={false}
                  showLeftAxis={false}
                  offsetSec={night?.startOffsetSec}
                  startIso={night?.start}
                  endIso={night?.end}
                />
              </div>
            </section>

            <div className="v5-vital-detail-footer">
              <Link to={`/health/vitals/overview?date=${date}`}>
                <IconArrowLeft />
                All vitals
              </Link>
              <Link to={`/health/sleep?date=${date}`}>
                Sleep details
                <IconArrowRight />
              </Link>
            </div>
          </>
        )}
      </main>
    )
  }

  // --- Vitals overview screen (s45 overnight / s46 latest) ---
  const vitalTiles: VitalTileItem<V5VitalMetricId>[] = VITAL_ORDER.map((id) => {
    const meta = VITAL_META[id]
    const m = metricsById.get(id)
    const day = m?.days.find((d) => d.date === date)
    const val = mode === 'overnight'
      ? (nightDetailQuery.data?.vitals.find((v) => v.metric === id)?.avg ?? day?.sleep?.avg)
      : m?.latest?.v
    return {
      key: id,
      label: meta.tileLabel,
      value: formatVitalValue(id, val),
      unit: id === 'RESPIRATORY_RATE' ? 'brpm' : meta.shortUnit,
      icon: vitalTileIcon(id),
      color: meta.vitalVar,
      iconColor: meta.vitalVar,
      unavailable: val == null,
      ariaLabel: `${meta.tileLabel}: ${formatVitalValue(id, val)} ${meta.shortUnit}`,
    }
  })

  const nightPoints = (sleepVital?.samples ?? []).map((s) => ({ tMs: Date.parse(s.t), v: s.v }))
  const daytimePoints = (daytimeSeriesQuery.data ?? [])
    .filter((r) => typeof r.value === 'number')
    .map((r) => ({ tMs: Date.parse(r.startTime), v: r.value as number }))
  const tracePoints = mode === 'overnight' ? nightPoints : daytimePoints
  const traceValues = tracePoints.map((p) => p.v)

  const customOverviewTicks =
    selectedMetric === 'HEART_RATE'
      ? mode === 'overnight'
        ? [48, 54, 60]
        : [60, 76, 92]
      : undefined

  const intervalLabel = night
    ? `${formatLocalClock(night.start, night.startOffsetSec)} – ${formatLocalClock(night.end, night.endOffsetSec)}`
    : ''
  const syncText = formatSyncLabel(syncStatusQuery.data, selectedMetric, today)
  const traceMin = traceValues.length ? Math.min(...traceValues) : (sleepVital?.min ?? todayEntry?.sleep?.min)
  const traceMax = traceValues.length ? Math.max(...traceValues) : (sleepVital?.max ?? todayEntry?.sleep?.max)
  const displayPrimary = mode === 'overnight'
    ? formatVitalValue(selectedMetric, sleepVital?.avg ?? todayEntry?.sleep?.avg)
    : formatVitalValue(selectedMetric, activeMetricData?.latest?.v)

  return (
    <main className={`v5-page ${mode === 'overnight' ? 'v5-domain-sleep' : 'v5-domain-health'}`}>
      <BackHeader
        title={mode === 'overnight' ? 'Overnight vitals' : 'Vitals'}
        fallbackTo={mode === 'overnight' ? `/health/sleep?date=${date}` : '/health'}
        className="v5-back-header--left"
        right={<HeaderDatePill date={date} maxDate={today} onChange={changeDate} />}
      />

      <div style={{ marginTop: '4px' }}>
        <SegmentedSelector
          ariaLabel="Vitals mode"
          className={mode === 'overnight' ? 'v5-segment--sleep' : ''}
          value={mode}
          onChange={changeMode}
          options={[
            { value: 'latest', label: 'Latest readings' },
            { value: 'overnight', label: 'Sleep averages' },
          ]}
        />
      </div>

      <div className="v5-sync-row" style={{ marginTop: '12px' }}>
        <span className="v5-sync-row-left">
          <span
            style={{
              display: 'inline-flex',
              color: mode === 'overnight' ? 'var(--v5-sleep-action)' : 'var(--v5-nutrition-action)',
            }}
            aria-hidden="true"
          >
            {mode === 'overnight' ? <IconMoonOutline /> : <IconRefreshCw />}
          </span>
          {mode === 'overnight' ? 'Overnight averages' : 'Latest values'}
        </span>
        <span>{mode === 'overnight' ? intervalLabel : (syncText ?? 'Synced today')}</span>
      </div>

      {overviewQuery.isLoading && <p>Loading vitals…</p>}
      {overviewQuery.isError && <p className="error">Could not load vitals.</p>}

      {overviewQuery.data && (
        <>
          <VitalTileRow
            items={vitalTiles}
            selectedKey={selectedMetric}
            onSelect={(id) => setSelectedMetric(id)}
            ariaLabel={mode === 'overnight' ? 'Overnight vitals' : 'Latest vitals'}
            tileHeight={99}
          />

          <section className="v5-card" style={{ marginTop: '12px' }} aria-label="Selected vital trace">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '6px' }}>
              <h2 className="v5-sleep-chart-title">{activeMeta.fullName}</h2>
              <span className="v5-stage-row-meta">
                {selectedMetric === 'RESPIRATORY_RATE' ? 'brpm' : activeMeta.shortUnit}
              </span>
            </div>

            <AreaTraceSvg
              points={tracePoints}
              color={activeMeta.vitalVar}
              ariaLabel={`${activeMeta.fullName} ${mode} trace`}
              height={160}
              gradId={`ov-${mode}-${selectedMetric}`}
              decimals={activeMeta.decimals}
              showDots
              filledDots={mode === 'overnight'}
              customTicks={customOverviewTicks}
              offsetSec={mode === 'overnight' ? night?.startOffsetSec : null}
              startIso={mode === 'overnight' ? night?.start : undefined}
              endIso={mode === 'overnight' ? night?.end : undefined}
            />

            <div className="v5-vital-stats-triple">
              <div>
                <span>{mode === 'overnight' ? 'Average' : 'Latest'}</span>
                <strong data-testid="vitals-selected-value">
                  {displayPrimary}
                  <small>{selectedMetric === 'RESPIRATORY_RATE' ? 'brpm' : activeMeta.shortUnit}</small>
                </strong>
              </div>
              <div>
                <span>Lowest</span>
                <strong>{formatVitalValue(selectedMetric, traceMin)}</strong>
              </div>
              <div>
                <span>Highest</span>
                <strong>{formatVitalValue(selectedMetric, traceMax)}</strong>
              </div>
            </div>
          </section>

          <div style={{ marginTop: '12px' }}>
            <ListGroup>
              <ListRow
                leading={
                  <span style={{ color: 'var(--v5-sleep-action)', display: 'inline-flex' }}>
                    <IconTrendingUp />
                  </span>
                }
                title="7-day trend"
                to={`/health/vitals/${activeMeta.slug}?date=${date}`}
                chevron
              />
              <ListRow
                leading={
                  <span style={{ color: 'var(--v5-sleep-action)', display: 'inline-flex' }}>
                    <IconLayers />
                  </span>
                }
                title="Overlay on sleep stages"
                onClick={() => {
                  selectMetric(selectedMetric)
                  navigate(`/health/sleep?date=${date}`)
                }}
                chevron
              />
            </ListGroup>
          </div>

          <div style={{ textAlign: 'center', marginTop: '14px', paddingBottom: '12px' }}>
            <Link
              to={mode === 'overnight' ? `/health/sleep?date=${date}` : '/health'}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                fontSize: '13.5px',
                fontWeight: 650,
                color: 'var(--v5-ink)',
                textDecoration: 'none',
              }}
            >
              <IconArrowLeft className="v5-header-date-cal" />
              {mode === 'overnight' ? 'Sleep summary' : 'Health summary'}
            </Link>
          </div>
        </>
      )}
    </main>
  )
}
