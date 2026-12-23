import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import {
  fetchSleepNightDetail,
  fetchStress,
  type V5StressStatus,
  type V5StressWindow,
} from '../../api/client'
import { formatLocalDate } from '../../diary/formatDay'
import { formatLocalClock } from '../../health/sleepChart'
import { formatSecondsHm } from '../../health/sleepStats'
import {
  BackHeader,
  HeaderDatePill,
  IconWatch,
  SegmentedSelector,
} from '../../ui/v5'

type StressMode = 'awake' | 'sleep'

function bandLabel(score: number): 'Low' | 'Moderate' | 'High' {
  if (score <= 33) return 'Low'
  if (score <= 66) return 'Moderate'
  return 'High'
}

function bandColor(score: number, mode: StressMode): string {
  if (score <= 33) return mode === 'sleep' ? 'var(--v5-stress-sleep-low)' : 'var(--v5-stress-low)'
  if (score <= 66) return mode === 'sleep' ? 'var(--v5-stress-sleep-moderate)' : 'var(--v5-stress-moderate)'
  return 'var(--v5-stress-high)'
}

function formatLongMin(totalMin: number): string {
  const m = Math.max(0, Math.round(totalMin))
  const h = Math.floor(m / 60)
  const rem = m % 60
  if (h === 0) return `${rem} min`
  if (rem === 0) return `${h} h`
  return `${h} h ${rem} min`
}

function splitHm(totalSec: number): { h: number; m: number } {
  const m = Math.max(0, Math.round(totalSec / 60))
  return { h: Math.floor(m / 60), m: m % 60 }
}

function unavailableCopy(
  status: V5StressStatus,
  baselineDays?: number | null,
  requiredDays?: number | null,
): string {
  switch (status) {
    case 'NO_NIGHT':
      return 'No sleep session was recorded for this date.'
    case 'NO_HRV':
      return 'Stress is unavailable because no HRV readings were recorded in this window.'
    case 'NO_HEART_RATE':
      return 'Stress is unavailable because no heart-rate readings were recorded in this window.'
    case 'CALIBRATING':
      return `Building your personal baseline (${baselineDays ?? 0} of ${requiredDays ?? 3} days ready).`
    case 'NO_OVERLAP':
      return 'HRV and heart-rate readings did not overlap outside exercise sessions in this window.'
    default:
      return 'Stress is unavailable for this window.'
  }
}

function StressSeriesChart({
  windowData,
  mode,
  offsetSec,
}: {
  windowData: V5StressWindow
  mode: StressMode
  offsetSec?: number | null
}) {
  const slots = windowData.slots
  if (slots.length === 0) return null
  const startMs = Date.parse(slots[0].start)
  const endMs = Date.parse(slots[slots.length - 1].end)
  const spanMs = Math.max(1, endMs - startMs)
  const W = 326
  const H = 160
  const PAD_L = 28
  const PAD_R = 6
  const PAD_T = 12
  const PAD_B = 26
  const innerW = W - PAD_L - PAD_R
  const innerH = H - PAD_T - PAD_B

  // Awake window (<= 3.5 h): 5 evenly-spaced ticks (e.g. 07:04, 07:42, 08:21, 09:00, 09:38).
  // Sleep window (> 3.5 h): round-hour interior ticks (e.g. 23:06, 01:00, 03:00, 05:00, 07:04).
  const ticks: Array<{ x: number; label: string; anchor: 'start' | 'middle' | 'end' }> = []
  const hourMs = 3600 * 1000
  const spanHours = spanMs / hourMs
  if (spanHours <= 3.5) {
    for (const r of [0, 0.25, 0.5, 0.75, 1]) {
      const ms = startMs + r * spanMs
      ticks.push({
        x: PAD_L + r * innerW,
        label: formatLocalClock(new Date(ms).toISOString(), offsetSec),
        anchor: r === 0 ? 'start' : r === 1 ? 'end' : 'middle',
      })
    }
  } else {
    ticks.push({
      x: PAD_L,
      label: formatLocalClock(new Date(startMs).toISOString(), offsetSec),
      anchor: 'start',
    })
    const offsetMs = (offsetSec ?? 0) * 1000
    const firstLocal = startMs + offsetMs
    const endLocal = endMs + offsetMs
    let tickLocal = Math.ceil((firstLocal + 90 * 60 * 1000) / hourMs) * hourMs
    while (tickLocal < endLocal - 75 * 60 * 1000) {
      const tickUtc = tickLocal - offsetMs
      ticks.push({
        x: PAD_L + ((tickUtc - startMs) / spanMs) * innerW,
        label: formatLocalClock(new Date(tickUtc).toISOString(), offsetSec),
        anchor: 'middle',
      })
      tickLocal += 2 * hourMs
    }
    ticks.push({
      x: PAD_L + innerW,
      label: formatLocalClock(new Date(endMs).toISOString(), offsetSec),
      anchor: 'end',
    })
  }

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="v5-sleep-svg" role="img" aria-label={`${mode === 'awake' ? 'Awake' : 'Sleep'} stress series`}>
      {[0, 33, 66, 100].map((v) => {
        const y = PAD_T + (1 - v / 100) * innerH
        return (
          <g key={v}>
            <line
              x1={PAD_L}
              x2={W - PAD_R}
              y1={y}
              y2={y}
              stroke="var(--v5-divider)"
              strokeDasharray="2 3"
              opacity={0.75}
            />
            <text x={PAD_L - 6} y={y + 3.5} textAnchor="end" fontSize="10" fill="var(--v5-secondary)">
              {v}
            </text>
          </g>
        )
      })}
      {slots.map((slot, i) => {
        const sMs = Date.parse(slot.start)
        const eMs = Date.parse(slot.end)
        const slotW = ((eMs - sMs) / spanMs) * innerW
        const x = PAD_L + ((sMs - startMs) / spanMs) * innerW
        const w = Math.max(1.8, slotW * 0.68)
        const h = Math.max(3, (slot.score / 100) * innerH)
        return (
          <rect
            key={`${slot.start}-${i}`}
            x={x + (slotW - w) / 2}
            y={PAD_T + innerH - h}
            width={w}
            height={h}
            rx={1.5}
            fill={bandColor(slot.score, mode)}
          />
        )
      })}
      {ticks.map((t, i) => (
        <text
          key={`${t.label}-${i}`}
          x={t.x}
          y={H - 6}
          textAnchor={t.anchor}
          fontSize="10"
          fill="var(--v5-secondary)"
        >
          {t.label}
        </text>
      ))}
    </svg>
  )
}

export default function StressPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const today = formatLocalDate()
  const initialMode: StressMode = searchParams.get('mode') === 'sleep' ? 'sleep' : 'awake'
  const [mode, setMode] = useState<StressMode>(initialMode)
  const [date, setDate] = useState(() => searchParams.get('date') || today)

  const stressQuery = useQuery({
    queryKey: ['health', 'v5', 'stress', date],
    queryFn: () => fetchStress({ date }),
  })
  const nightDetailQuery = useQuery({
    queryKey: ['health', 'v5', 'sleep-detail', date],
    queryFn: () => fetchSleepNightDetail(date),
    enabled: mode === 'sleep',
    retry: false,
  })

  function changeMode(next: StressMode) {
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

  const activeWindow = stressQuery.data
    ? mode === 'sleep'
      ? stressQuery.data.duringSleep
      : stressQuery.data.awake
    : null

  const lowMin = activeWindow?.levelSec ? Math.round(activeWindow.levelSec.low / 60) : 0
  const modMin = activeWindow?.levelSec ? Math.round(activeWindow.levelSec.moderate / 60) : 0
  const highMin = activeWindow?.levelSec ? Math.round(activeWindow.levelSec.high / 60) : 0
  const totalMin = lowMin + modMin + highMin
  const safeTotal = Math.max(1, totalMin)

  const primaryScore =
    mode === 'sleep'
      ? activeWindow?.average ?? null
      : activeWindow?.latest?.score ?? activeWindow?.average ?? null
  const primaryBand = primaryScore != null ? bandLabel(primaryScore) : null
  const primaryColor = primaryScore != null ? bandColor(primaryScore, mode) : 'var(--v5-secondary)'

  const sleepNight = nightDetailQuery.data?.night ?? null
  const asleepHm = sleepNight ? splitHm(sleepNight.asleepSec) : null
  const awakeExcludedMin = sleepNight ? Math.round(sleepNight.stageSec.AWAKE / 60) : null
  const lowColor = mode === 'sleep' ? 'var(--v5-stress-sleep-low)' : 'var(--v5-stress-low)'
  const modColor = mode === 'sleep' ? 'var(--v5-stress-sleep-moderate)' : 'var(--v5-stress-moderate)'
  const highColor = 'var(--v5-stress-high)'

  return (
    <main className={`v5-page ${mode === 'sleep' ? 'v5-domain-sleep' : 'v5-domain-health'}`}>
      <BackHeader
        title={mode === 'sleep' ? 'Sleep stress' : 'Stress'}
        fallbackTo={mode === 'sleep' ? `/health/sleep?date=${date}` : '/health'}
        className="v5-back-header--left"
        right={<HeaderDatePill date={date} maxDate={today} onChange={changeDate} />}
      />

      <div style={{ marginTop: '4px' }}>
        <SegmentedSelector
          ariaLabel="Stress window"
          className={mode === 'sleep' ? 'v5-segment--sleep' : ''}
          value={mode}
          onChange={changeMode}
          options={[
            { value: 'awake', label: 'Awake' },
            { value: 'sleep', label: 'During sleep' },
          ]}
        />
      </div>

      {stressQuery.isLoading && <p style={{ marginTop: '12px' }}>Loading stress…</p>}
      {stressQuery.isError && (
        <div role="alert" style={{ marginTop: '12px' }}>
          <p className="error">Could not load stress data.</p>
          <button
            type="button"
            className="btn btn-secondary btn-compact"
            onClick={() => void stressQuery.refetch()}
          >
            Try again
          </button>
        </div>
      )}

      {activeWindow && activeWindow.status !== 'OK' && (
        <section className="v5-card" style={{ marginTop: '12px' }} data-testid="stress-unavailable">
          <h2 className="v5-sleep-chart-title">Stress unavailable</h2>
          <p className="v5-metric-card-sub" style={{ marginTop: '6px' }}>
            {unavailableCopy(activeWindow.status, activeWindow.baselineDays, activeWindow.requiredDays)}
          </p>
        </section>
      )}

      {activeWindow && activeWindow.status === 'OK' && (
        <>
          <section className="v5-card" style={{ marginTop: '12px' }} aria-label="Stress summary">
            <div className="v5-stress-hero">
              <div>
                <span className="v5-metric-card-label">
                  {mode === 'sleep'
                    ? 'Overnight average'
                    : activeWindow.latest
                      ? `Latest score · ${formatLocalClock(activeWindow.latest.t)}`
                      : 'Awake latest'}
                </span>
                <p className="v5-stress-score" data-testid="stress-primary-score">
                  {primaryScore ?? '—'}
                  {primaryScore != null && <span>/ 100</span>}
                </p>
              </div>
              {primaryBand && (
                <span
                  className="v5-stress-badge"
                  style={{
                    color: primaryColor,
                    background: `color-mix(in srgb, ${primaryColor} 14%, transparent)`,
                  }}
                >
                  <span
                    className="v5-stress-badge-dot"
                    style={{ background: primaryColor }}
                    aria-hidden="true"
                  />
                  {primaryBand}
                </span>
              )}
            </div>

            <div style={{ marginTop: '10px' }}>
              <StressSeriesChart
                windowData={activeWindow}
                mode={mode}
                offsetSec={mode === 'sleep' ? sleepNight?.startOffsetSec : null}
              />
            </div>

            <div className="v5-stress-stats-row">
              <div>
                <span>Lowest</span>
                <strong>{activeWindow.lowest ?? '—'}</strong>
              </div>
              {mode === 'sleep' ? (
                <>
                  <div>
                    <span>Highest</span>
                    <strong>{activeWindow.highest ?? '—'}</strong>
                  </div>
                  <div>
                    <span>Time asleep</span>
                    <strong>
                      {asleepHm ? (
                        <>
                          {asleepHm.h}
                          <span className="v5-sleep-stat-unit">h</span>
                          {asleepHm.m}
                          <span className="v5-sleep-stat-unit">min</span>
                        </>
                      ) : (
                        formatLongMin(totalMin)
                      )}
                    </strong>
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <span>Average</span>
                    <strong>{activeWindow.average ?? '—'}</strong>
                  </div>
                  <div>
                    <span>Highest</span>
                    <strong>{activeWindow.highest ?? '—'}</strong>
                  </div>
                </>
              )}
            </div>
          </section>

          <section className="v5-card" style={{ marginTop: '12px' }} aria-label="Time by stress level">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
              <h2 className="v5-sleep-chart-title">Time by level</h2>
              <span className="v5-stage-row-meta">{formatLongMin(totalMin)}</span>
            </div>

            <div className="v5-stress-stack-bar" role="img" aria-label={`Low ${lowMin} min, moderate ${modMin} min, high ${highMin} min`}>
              {lowMin > 0 && (
                <div
                  className="v5-stress-stack-seg"
                  style={{ width: `${(lowMin / safeTotal) * 100}%`, background: lowColor }}
                />
              )}
              {modMin > 0 && (
                <div
                  className="v5-stress-stack-seg"
                  style={{ width: `${(modMin / safeTotal) * 100}%`, background: modColor }}
                />
              )}
              {highMin > 0 && (
                <div
                  className="v5-stress-stack-seg"
                  style={{ width: `${(highMin / safeTotal) * 100}%`, background: highColor }}
                />
              )}
            </div>

            <div className="v5-stress-level-row" data-testid="stress-band-low">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                <span className="v5-stress-badge-dot" style={{ background: lowColor }} aria-hidden="true" />
                <span>Low</span>
                <span className="v5-stage-row-meta">0–33</span>
              </span>
              <strong>
                <span className="sr-only">{lowMin} min</span>
                <span aria-hidden="true">{formatLongMin(lowMin)}</span>
              </strong>
            </div>
            <div className="v5-stress-level-row" data-testid="stress-band-moderate">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                <span className="v5-stress-badge-dot" style={{ background: modColor }} aria-hidden="true" />
                <span>Moderate</span>
                <span className="v5-stage-row-meta">34–66</span>
              </span>
              <strong>
                <span className="sr-only">{modMin} min</span>
                <span aria-hidden="true">{formatLongMin(modMin)}</span>
              </strong>
            </div>
            <div className="v5-stress-level-row" data-testid="stress-band-high">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                <span className="v5-stress-badge-dot" style={{ background: highColor }} aria-hidden="true" />
                <span>High</span>
                <span className="v5-stage-row-meta">67–100</span>
              </span>
              <strong>
                <span className="sr-only">{highMin} min</span>
                <span aria-hidden="true">{formatLongMin(highMin)}</span>
              </strong>
            </div>
          </section>
        </>
      )}

      <div className={`v5-stress-note ${mode === 'sleep' ? 'v5-stress-note--sleep' : ''}`.trim()}>
        <IconWatch />
        <span>
          {mode === 'sleep' && sleepNight
            ? `Your overnight estimate covers time asleep (${formatSecondsHm(sleepNight.asleepSec)})${awakeExcludedMin ? ` and excludes the ${awakeExcludedMin} minutes you were awake` : ''}. Estimated from HRV and heart rate relative to your baseline — not a medical measure.`
            : 'Estimated from heart rate variability and heart rate relative to your recent baseline. A higher score means more estimated stress. Not a medical measure.'}
        </span>
      </div>
    </main>
  )
}
