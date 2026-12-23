import { useMemo, useRef, type PointerEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type {
  V5MovementPoint,
  V5SleepNight,
  V5SleepStageCode,
  V5SleepStageInterval,
  V5SleepVitalSeries,
  V5VitalMetricId,
} from '../../api/client'
import {
  computeGapThresholdMs,
  computeRightAxis,
  findNearestSample,
  formatLocalClock,
  formatVitalValue,
  normalizeMovementBars,
  splitSeriesIntoSegments,
  stageAtInstant,
  stageDisplayLabel,
  timeToRatio,
  VITAL_META,
} from '../../health/sleepChart'
import { useSleepInspection } from '../../health/sleepInspectionContext'
import {
  IconActivity,
  IconAudioLines,
  IconChevronRight,
  IconDroplets,
  IconHeartOutline,
  IconThermometer,
  IconWind,
} from '../../ui/v5/v5Icons'

const BAND_ORDER: Array<{ code: V5SleepStageCode; label: string; fill: string; labelColor: string }> = [
  { code: 'AWAKE', label: 'Awake', fill: 'var(--v5-stage-awake)', labelColor: 'var(--v5-stage-label-awake)' },
  { code: 'REM', label: 'REM', fill: 'var(--v5-stage-rem)', labelColor: 'var(--v5-stage-label-rem)' },
  { code: 'LIGHT', label: 'Light', fill: 'var(--v5-stage-light)', labelColor: 'var(--v5-stage-label-light)' },
  { code: 'DEEP', label: 'Deep', fill: 'var(--v5-stage-deep)', labelColor: 'var(--v5-stage-label-deep)' },
]

const BAND_INDEX = new Map<V5SleepStageCode, number>([
  ['AWAKE', 0],
  ['REM', 1],
  ['LIGHT', 2],
  ['DEEP', 3],
])

function VitalHeadingIcon({ id, color }: { id: V5VitalMetricId; color: string }) {
  return (
    <span style={{ color, display: 'inline-flex' }} aria-hidden="true">
      {id === 'HEART_RATE' && <IconHeartOutline />}
      {id === 'OXYGEN_SATURATION' && <IconDroplets />}
      {id === 'HRV_RMSSD' && <IconActivity />}
      {id === 'RESPIRATORY_RATE' && <IconWind />}
      {id === 'BODY_TEMPERATURE' && <IconThermometer />}
    </span>
  )
}

export function SleepStagesChart({
  night,
  stages,
  vitals,
  movementPoints,
  title = 'Sleep stages',
  allowMovementToggle = true,
  height = 175,
  movementSyncLabel = null,
  breakdownTo,
  breakdownState,
  headerRight,
}: {
  night: V5SleepNight
  stages: V5SleepStageInterval[]
  vitals: V5SleepVitalSeries[]
  movementPoints: V5MovementPoint[] | null
  title?: string
  allowMovementToggle?: boolean
  height?: number
  movementSyncLabel?: string | null
  breakdownTo?: string
  breakdownState?: unknown
  headerRight?: ReactNode
}) {
  const { metric, movement, inspectedAt, setInspectedAt, toggleMovement } = useSleepInspection()
  const svgRef = useRef<SVGSVGElement | null>(null)
  const draggingRef = useRef(false)

  const startMs = Date.parse(night.start)
  const endMs = Date.parse(night.end)
  const spanMs = Math.max(1, endMs - startMs)

  const activeVitalSeries = useMemo(
    () => (metric ? vitals.find((v) => v.metric === metric) ?? null : null),
    [metric, vitals],
  )
  const samples = activeVitalSeries?.samples ?? []
  const hasOverlay = Boolean(metric && samples.length > 0)
  const showMovement = movement && !metric && Boolean(movementPoints && movementPoints.length > 0)
  const hasMovementData = Boolean(movementPoints && movementPoints.length > 0)

  const PLOT_W = 326
  const PLOT_H = height
  const PLOT_TOP = 8
  const PLOT_LEFT = 46
  const PLOT_RIGHT = hasOverlay ? 293 : 321
  const PLOT_BOTTOM = PLOT_H - 29 // 138 for H=175, 155 for H=192
  const INNER_W = PLOT_RIGHT - PLOT_LEFT
  const INNER_H = PLOT_BOTTOM - PLOT_TOP
  const BAND_H = INNER_H / 4
  const FILL_H = BAND_H * 0.7

  const gapThresholdMs = useMemo(() => computeGapThresholdMs(samples), [samples])
  const axis = useMemo(
    () => (hasOverlay && metric ? computeRightAxis(samples, metric) : null),
    [hasOverlay, metric, samples],
  )
  const segments = useMemo(
    () => (hasOverlay ? splitSeriesIntoSegments(samples, gapThresholdMs) : []),
    [hasOverlay, samples, gapThresholdMs],
  )
  const movementBars = useMemo(
    () => (showMovement && movementPoints ? normalizeMovementBars(movementPoints, startMs, endMs) : []),
    [showMovement, movementPoints, startMs, endMs],
  )

  const xForMs = (ms: number) => PLOT_LEFT + timeToRatio(ms, startMs, endMs) * INNER_W
  const yForValue = (val: number) => {
    if (!axis || axis.max === axis.min) return PLOT_TOP + INNER_H / 2
    const ratio = (val - axis.min) / (axis.max - axis.min)
    return PLOT_BOTTOM - Math.max(0, Math.min(1, ratio)) * INNER_H
  }

  // Compute 5 clean clock ticks (e.g. 23:06, 01:00, 03:00, 05:00, 07:04) without edge overlap.
  const timeTicks = useMemo(() => {
    const startLabel = formatLocalClock(night.start, night.startOffsetSec)
    const endLabel = formatLocalClock(night.end, night.endOffsetSec)
    const out: Array<{ label: string; x: number; anchor: 'start' | 'middle' | 'end' }> = [
      { label: startLabel, x: PLOT_LEFT, anchor: 'start' },
    ]
    const offsetMs = (night.startOffsetSec ?? 0) * 1000
    const hourMs = 3600 * 1000
    const stepMs = 2 * hourMs
    const firstLocal = startMs + offsetMs
    const endLocal = endMs + offsetMs
    // Start at next whole hour at least 90 min after bedtime; keep >= 75 min from wake.
    let tickLocal = Math.ceil((firstLocal + 90 * 60 * 1000) / hourMs) * hourMs
    while (tickLocal < endLocal - 75 * 60 * 1000) {
      const tickUtc = tickLocal - offsetMs
      out.push({
        label: formatLocalClock(new Date(tickUtc).toISOString(), night.startOffsetSec),
        x: xForMs(tickUtc),
        anchor: 'middle',
      })
      tickLocal += stepMs
    }
    out.push({ label: endLabel, x: PLOT_RIGHT, anchor: 'end' })
    return out
  }, [night.start, night.end, night.startOffsetSec, night.endOffsetSec, startMs, endMs, PLOT_LEFT, PLOT_RIGHT])

  // Stage transition connectors
  const connectors = useMemo(() => {
    const list: Array<{ x: number; y1: number; y2: number; color: string }> = []
    for (let i = 0; i < stages.length - 1; i++) {
      const a = stages[i]
      const b = stages[i + 1]
      const idxA = BAND_INDEX.get(a.stage)
      const idxB = BAND_INDEX.get(b.stage)
      if (idxA == null || idxB == null || idxA === idxB) continue
      const yA = PLOT_TOP + idxA * BAND_H + BAND_H / 2
      const yB = PLOT_TOP + idxB * BAND_H + BAND_H / 2
      const x = xForMs(Date.parse(a.end))
      list.push({
        x,
        y1: Math.min(yA, yB),
        y2: Math.max(yA, yB),
        color: BAND_ORDER[idxB].fill,
      })
    }
    return list
  }, [stages, BAND_H, PLOT_TOP, startMs, endMs, INNER_W])

  // Resolve inspected instant + nearest sample + stage
  const inspectedMs = inspectedAt ? Date.parse(inspectedAt) : null
  const clampedInspectedMs =
    inspectedMs != null && Number.isFinite(inspectedMs) && inspectedMs >= startMs && inspectedMs <= endMs
      ? inspectedMs
      : null

  const inspection = useMemo(() => {
    if (clampedInspectedMs == null) return null
    if (hasOverlay && metric) {
      const { sample, withinGap } = findNearestSample(samples, clampedInspectedMs, gapThresholdMs)
      if (!sample || !withinGap) {
        return {
          mode: 'gap' as const,
          timeLabel: formatLocalClock(new Date(clampedInspectedMs).toISOString(), night.startOffsetSec),
          stage: stageAtInstant(stages, clampedInspectedMs, endMs),
          valueLabel: null,
          x: xForMs(clampedInspectedMs),
          y: null,
        }
      }
      const sMs = Date.parse(sample.t)
      return {
        mode: 'sample' as const,
        sampleMs: sMs,
        timeLabel: formatLocalClock(sample.t, night.startOffsetSec),
        stage: stageAtInstant(stages, sMs, endMs),
        valueLabel: `${formatVitalValue(metric, sample.v)} ${VITAL_META[metric].unit}`,
        x: xForMs(sMs),
        y: yForValue(sample.v),
      }
    }
    return {
      mode: 'stage' as const,
      timeLabel: formatLocalClock(new Date(clampedInspectedMs).toISOString(), night.startOffsetSec),
      stage: stageAtInstant(stages, clampedInspectedMs, endMs),
      valueLabel: null,
      x: xForMs(clampedInspectedMs),
      y: null,
    }
  }, [clampedInspectedMs, hasOverlay, metric, samples, gapThresholdMs, night.startOffsetSec, stages, endMs])

  function inspectFromClientX(clientX: number) {
    const svg = svgRef.current
    if (!svg) return
    const rect = svg.getBoundingClientRect()
    if (rect.width <= 0) return
    const viewX = ((clientX - rect.left) / rect.width) * PLOT_W
    const ratio = Math.max(0, Math.min(1, (viewX - PLOT_LEFT) / INNER_W))
    const rawMs = startMs + ratio * spanMs
    if (hasOverlay && samples.length > 0) {
      const { sample, withinGap } = findNearestSample(samples, rawMs, gapThresholdMs)
      if (sample && withinGap) {
        setInspectedAt(sample.t)
        return
      }
      setInspectedAt(new Date(rawMs).toISOString())
      return
    }
    setInspectedAt(new Date(rawMs).toISOString())
  }

  function handlePointerDown(e: PointerEvent<SVGSVGElement>) {
    draggingRef.current = true
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId)
    } catch {
      // ignore in jsdom / unsupported environments
    }
    inspectFromClientX(e.clientX)
  }

  function handlePointerMove(e: PointerEvent<SVGSVGElement>) {
    if (!draggingRef.current) return
    inspectFromClientX(e.clientX)
  }

  function handlePointerEnd() {
    draggingRef.current = false
  }

  function handleKeyDown(e: React.KeyboardEvent<SVGSVGElement>) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    e.preventDefault()
    if (samples.length > 0) {
      const currentMs = clampedInspectedMs ?? Date.parse(samples[0].t)
      let idx = 0
      let best = Infinity
      samples.forEach((s, i) => {
        const d = Math.abs(Date.parse(s.t) - currentMs)
        if (d < best) {
          best = d
          idx = i
        }
      })
      const nextIdx = e.key === 'ArrowRight' ? Math.min(samples.length - 1, idx + 1) : Math.max(0, idx - 1)
      setInspectedAt(samples[nextIdx].t)
      return
    }
    const stepMs = 15 * 60 * 1000
    const base = clampedInspectedMs ?? startMs
    const nextMs = e.key === 'ArrowRight' ? Math.min(endMs, base + stepMs) : Math.max(startMs, base - stepMs)
    setInspectedAt(new Date(nextMs).toISOString())
  }

  const overlayColor = metric ? VITAL_META[metric].overlayVar : 'var(--v5-sleep-action)'
  const activeMeta: (typeof VITAL_META)[V5VitalMetricId] | null = metric ? VITAL_META[metric] : null

  return (
    <section className="v5-sleep-chart-card" aria-label={title}>
      <div className="v5-sleep-chart-head">
        {activeMeta && hasOverlay ? (
          <h2 className="v5-sleep-chart-title">
            <VitalHeadingIcon id={activeMeta.id} color={overlayColor} />
            <span>{activeMeta.fullName}</span>
            <span className="v5-sleep-chart-unit" style={{ color: overlayColor }}>
              {activeMeta.unit}
            </span>
          </h2>
        ) : showMovement ? (
          <h2 className="v5-sleep-chart-title">
            <span style={{ color: 'var(--v5-overlay-movement)', display: 'inline-flex' }} aria-hidden="true">
              <IconAudioLines />
            </span>
            Movement
          </h2>
        ) : (
          <h2 className="v5-sleep-chart-title">{title}</h2>
        )}
        {headerRight ? (
          <span className="v5-sleep-chart-interval">{headerRight}</span>
        ) : breakdownTo ? (
          <Link to={breakdownTo} state={breakdownState} className="v5-sleep-link-inline">
            Breakdown
            <IconChevronRight />
          </Link>
        ) : null}
      </div>

      <svg
        ref={svgRef}
        className="v5-sleep-svg"
        viewBox={`0 0 ${PLOT_W} ${PLOT_H}`}
        role="slider"
        tabIndex={0}
        aria-label={`${title} timeline${activeMeta ? ` with ${activeMeta.fullName} overlay` : ''}`}
        aria-valuemin={0}
        aria-valuemax={Math.round(spanMs / 60000)}
        aria-valuenow={clampedInspectedMs != null ? Math.round((clampedInspectedMs - startMs) / 60000) : 0}
        aria-valuetext={
          inspection
            ? `${inspection.timeLabel}, ${inspection.stage ? stageDisplayLabel(inspection.stage) : 'Unknown'}${inspection.valueLabel ? `, ${inspection.valueLabel}` : ''}`
            : 'Use arrow keys or tap chart to inspect'
        }
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        onPointerLeave={handlePointerEnd}
        onKeyDown={handleKeyDown}
        data-testid="sleep-stages-chart"
      >
        {/* Subtle vertical guides at time ticks */}
        {timeTicks.map((tick) => (
          <line
            key={`guide-${tick.label}`}
            x1={tick.x}
            x2={tick.x}
            y1={PLOT_TOP}
            y2={PLOT_BOTTOM}
            stroke="var(--v5-sleep-divider)"
            strokeWidth={0.9}
            strokeDasharray="2 3"
          />
        ))}

        {/* Horizontal band guides */}
        {BAND_ORDER.map((band, idx) => (
          <line
            key={`hguide-${band.code}`}
            x1={PLOT_LEFT}
            x2={PLOT_RIGHT}
            y1={PLOT_TOP + idx * BAND_H + BAND_H / 2}
            y2={PLOT_TOP + idx * BAND_H + BAND_H / 2}
            stroke="var(--v5-sleep-divider)"
            strokeWidth={0.75}
            strokeDasharray="2 3"
            opacity={0.7}
          />
        ))}

        {/* Horizontal band labels */}
        {BAND_ORDER.map((band, idx) => (
          <text
            key={band.code}
            x={PLOT_LEFT - 7}
            y={PLOT_TOP + idx * BAND_H + BAND_H * 0.56}
            textAnchor="end"
            fontSize="10"
            fontWeight="600"
            fill={band.labelColor}
          >
            {band.label}
          </text>
        ))}

        {/* Stage connectors + rounded bands driven by exact [start, end) instants */}
        <g opacity={hasOverlay || showMovement ? 0.74 : 1}>
          {connectors.map((c, idx) => (
            <line
              key={`conn-${idx}`}
              x1={c.x}
              x2={c.x}
              y1={c.y1}
              y2={c.y2}
              stroke={c.color}
              strokeWidth={1.1}
              opacity={0.42}
            />
          ))}
          {stages.map((seg, i) => {
            const x1 = xForMs(Date.parse(seg.start))
            const x2 = xForMs(Date.parse(seg.end))
            const w = Math.max(1.4, x2 - x1)
            if (seg.stage === 'ASLEEP_UNSPECIFIED') {
              return (
                <rect
                  key={`${seg.stage}-${seg.start}-${i}`}
                  x={x1}
                  y={PLOT_TOP + BAND_H}
                  width={w}
                  height={INNER_H - BAND_H}
                  rx={3}
                  fill="var(--v5-sleep-secondary)"
                  opacity={0.28}
                  data-stage="ASLEEP_UNSPECIFIED"
                />
              )
            }
            const bandIdx = BAND_INDEX.get(seg.stage)
            if (bandIdx == null) return null
            const band = BAND_ORDER[bandIdx]
            const y = PLOT_TOP + bandIdx * BAND_H + (BAND_H - FILL_H) / 2
            return (
              <rect
                key={`${seg.stage}-${seg.start}-${i}`}
                x={x1}
                y={y}
                width={w}
                height={FILL_H}
                rx={3.5}
                fill={band.fill}
                data-stage={seg.stage}
              />
            )
          })}
        </g>

        {/* Relative movement bars (narrow separated columns) */}
        {showMovement &&
          movementBars.map((bar, i) => {
            const slotW = (bar.endRatio - bar.startRatio) * INNER_W
            const w = Math.max(1.6, Math.min(2.6, slotW * 0.6))
            const x = PLOT_LEFT + bar.startRatio * INNER_W + (slotW - w) / 2
            const h = Math.max(2, bar.heightRatio * (INNER_H * 0.72))
            return (
              <rect
                key={`mv-${i}`}
                x={x}
                y={PLOT_BOTTOM - h}
                width={w}
                height={h}
                rx={1.2}
                fill="var(--v5-overlay-movement)"
                opacity={0.9}
                data-testid="movement-bar"
              />
            )
          })}

        {/* Vital overlay segments (broken across gaps > max(15m, 2.5*median)) */}
        {hasOverlay &&
          segments.map((seg, idx) => {
            if (seg.length === 1) {
              const s = seg[0]
              return (
                <circle
                  key={`dot-${idx}`}
                  cx={xForMs(Date.parse(s.t))}
                  cy={yForValue(s.v)}
                  r={2.5}
                  fill={overlayColor}
                />
              )
            }
            const d = seg
              .map((s, i) => `${i === 0 ? 'M' : 'L'} ${xForMs(Date.parse(s.t)).toFixed(2)} ${yForValue(s.v).toFixed(2)}`)
              .join(' ')
            return (
              <g key={`seg-${idx}`}>
                <path
                  d={d}
                  fill="none"
                  stroke="var(--v5-sleep-chart-halo)"
                  strokeWidth={5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d={d}
                  fill="none"
                  stroke={overlayColor}
                  strokeWidth={2.4}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  data-testid="vital-overlay-path"
                />
              </g>
            )
          })}

        {/* Right axis ticks for active overlay */}
        {hasOverlay && axis && activeMeta && (
          <g data-testid="overlay-right-axis" aria-hidden="true">
            {axis.ticks.map((tick) => (
              <text
                key={tick}
                x={PLOT_RIGHT + 6}
                y={yForValue(tick) + 3.5}
                fontSize="9.5"
                fontWeight="600"
                fill={overlayColor}
              >
                {tick}
              </text>
            ))}
          </g>
        )}

        {/* Vertical inspection cursor & dot */}
        {inspection && (
          <g data-testid="sleep-cursor">
            <line
              x1={inspection.x}
              x2={inspection.x}
              y1={PLOT_TOP}
              y2={PLOT_BOTTOM}
              stroke="var(--v5-sleep-cursor)"
              strokeWidth={1.3}
              strokeDasharray="3 2"
            />
            {inspection.y != null && (
              <g>
                <circle
                  cx={inspection.x}
                  cy={inspection.y}
                  r={7}
                  fill={overlayColor}
                  opacity={0.2}
                />
                <circle
                  cx={inspection.x}
                  cy={inspection.y}
                  r={4.8}
                  fill={overlayColor}
                  stroke="var(--v5-sleep-chart-halo)"
                  strokeWidth={2.5}
                />
              </g>
            )}
          </g>
        )}

        {/* Bottom 5 clock ticks */}
        {timeTicks.map((tick) => (
          <text
            key={tick.label + tick.anchor}
            x={tick.x}
            y={PLOT_H - 9}
            textAnchor={tick.anchor}
            fontSize="9.5"
            fontWeight="500"
            fill="var(--v5-sleep-secondary)"
          >
            {tick.label}
          </text>
        ))}
      </svg>

      {allowMovementToggle && (
        <div className="v5-sleep-chart-footer">
          {showMovement ? (
            <span className="v5-movement-key">
              <span className="v5-movement-dot" aria-hidden="true" />
              Movement intensity
            </span>
          ) : inspection ? (
            <span className="v5-sleep-readout-inline" data-testid="sleep-readout" aria-live="polite">
              {inspection.mode === 'gap' ? (
                <>
                  No reading near <strong>{inspection.timeLabel}</strong> ·{' '}
                  {inspection.stage ? stageDisplayLabel(inspection.stage) : 'Unknown'}
                </>
              ) : (
                <>
                  <strong>{inspection.timeLabel}</strong> ·{' '}
                  {inspection.stage ? stageDisplayLabel(inspection.stage) : 'Unknown'}
                  {inspection.mode === 'sample' && inspection.valueLabel && (
                    <>
                      {' · '}
                      <strong style={{ color: overlayColor }}>{inspection.valueLabel}</strong>
                    </>
                  )}
                </>
              )}
            </span>
          ) : (
            <span className="v5-sleep-chart-hint">Tap a vital below to overlay it</span>
          )}

          <button
            type="button"
            className={`v5-movement-toggle ${movement && !metric ? 'is-on' : ''}`.trim()}
            aria-pressed={movement && !metric}
            disabled={!hasMovementData && !movement}
            onClick={toggleMovement}
            title={hasMovementData ? 'Toggle relative movement bars' : (movementSyncLabel ?? 'Movement data unavailable')}
          >
            <IconActivity />
            {movement && !metric ? 'Movement ×' : hasMovementData ? 'Movement' : 'Movement'}
          </button>
        </div>
      )}

      {metric && !hasOverlay && (
        <p className="v5-metric-card-sub" role="status">
          Overlay unavailable: no sample series recorded for {VITAL_META[metric].fullName} during this night.
        </p>
      )}
    </section>
  )
}
