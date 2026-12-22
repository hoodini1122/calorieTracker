import { useId } from 'react'
import type { TrendPoint } from '../../health/trends'

const WIDTH = 300
const HEIGHT = 110
const PAD = 10

const AREA_WIDTH = 320
const AREA_HEIGHT = 132
const AREA_PAD_LEFT = 36
const AREA_PAD_RIGHT = 12
const AREA_PAD_TOP = 12
const AREA_PAD_BOTTOM = 26

function show(value: number | null, unit: string, maximumFractionDigits = 0): string {
  if (value === null) return 'No data'
  const number = new Intl.NumberFormat('en', { maximumFractionDigits }).format(value)
  return unit ? `${number} ${unit}` : number
}

function formatAxisNumber(value: number, maximumFractionDigits: number): string {
  return new Intl.NumberFormat('en', { maximumFractionDigits }).format(value)
}

function formatShortDate(label: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(label)
  if (!match) return label
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
  return new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(date)
}

function areaBounds(values: number[], fractionDigits: number): { min: number; max: number } {
  const rawMin = Math.min(...values)
  const rawMax = Math.max(...values)
  if (rawMin === rawMax) {
    const pad = fractionDigits > 0 ? 0.5 : 2
    return {
      min: rawMin >= 0 ? Math.max(0, rawMin - pad) : rawMin - pad,
      max: rawMax + pad,
    }
  }
  const range = rawMax - rawMin
  const pad = range * 0.18
  const min = rawMin >= 0 ? Math.max(0, rawMin - pad) : rawMin - pad
  const max = rawMax + pad
  return { min, max }
}

/**
 * A line chart with gaps. A null point breaks the line, so a day with no data is a visible gap, and a zero
 * is drawn at zero. The values are also listed in text, so the chart is readable without the drawing.
 *
 * Pass `variant="area"` for an auto-scaled time-series chart with gridlines, tinted area fill,
 * interactive point titles, and a min/avg/max summary row (ideal for vitals like SpO2 or temperature).
 */
export function TrendChart({
  label,
  unit,
  points,
  variant = 'default',
  color = 'var(--domain-health)',
  fractionDigits = 0,
}: {
  label: string
  unit: string
  points: TrendPoint[]
  variant?: 'default' | 'area'
  color?: string
  fractionDigits?: number
}) {
  const rawId = useId()
  const gradientId = `trend-area-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`

  if (variant === 'area') {
    const values = points.map((p) => p.value).filter((v): v is number => v !== null)
    if (values.length === 0) return null

    const { min, max } = areaBounds(values, fractionDigits)
    const span = max - min || 1
    const plotW = AREA_WIDTH - AREA_PAD_LEFT - AREA_PAD_RIGHT
    const plotH = AREA_HEIGHT - AREA_PAD_TOP - AREA_PAD_BOTTOM
    const baseY = AREA_PAD_TOP + plotH

    const xAt = (i: number) =>
      points.length <= 1 ? AREA_PAD_LEFT + plotW / 2 : AREA_PAD_LEFT + (i * plotW) / (points.length - 1)
    const yAt = (v: number) => baseY - ((v - min) / span) * plotH

    type PlottedPoint = { x: number; y: number; value: number; label: string }
    const runs: PlottedPoint[][] = []
    let current: PlottedPoint[] = []
    points.forEach((point, i) => {
      if (point.value === null) {
        if (current.length > 0) runs.push(current)
        current = []
        return
      }
      current.push({ x: xAt(i), y: yAt(point.value), value: point.value, label: point.label })
    })
    if (current.length > 0) runs.push(current)

    const yTicks = [max, (min + max) / 2, min]
    const xTickIndices =
      points.length <= 1
        ? [0]
        : points.length === 2
          ? [0, 1]
          : [0, Math.floor((points.length - 1) / 2), points.length - 1]

    const minVal = Math.min(...values)
    const maxVal = Math.max(...values)
    const avgVal = values.reduce((sum, v) => sum + v, 0) / values.length
    const statDigits = Math.max(fractionDigits, 1)

    return (
      <figure className="trend-chart trend-chart-area" style={{ ['--chart-accent' as string]: color }}>
        <svg
          viewBox={`0 0 ${AREA_WIDTH} ${AREA_HEIGHT}`}
          width="100%"
          role="img"
          aria-label={`${label}, ${points.length} days, ${values.length} recorded`}
        >
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity="0.24" />
              <stop offset="100%" stopColor={color} stopOpacity="0.02" />
            </linearGradient>
          </defs>

          {yTicks.map((tick, idx) => {
            const ty = yAt(tick)
            return (
              <g key={idx}>
                <line
                  className="trend-area-gridline"
                  x1={AREA_PAD_LEFT}
                  x2={AREA_WIDTH - AREA_PAD_RIGHT}
                  y1={ty}
                  y2={ty}
                />
                <text
                  className="trend-area-axis-label"
                  x={AREA_PAD_LEFT - 6}
                  y={ty + 3}
                  textAnchor="end"
                >
                  {formatAxisNumber(tick, fractionDigits > 0 ? 1 : 0)}
                </text>
              </g>
            )
          })}

          {xTickIndices.map((idx, pos) => {
            const point = points[idx]
            if (!point) return null
            const anchor = pos === 0 && xTickIndices.length > 1 ? 'start' : pos === xTickIndices.length - 1 && xTickIndices.length > 1 ? 'end' : 'middle'
            return (
              <text
                key={`${point.label}-${pos}`}
                className="trend-area-axis-label"
                x={xAt(idx)}
                y={AREA_HEIGHT - 7}
                textAnchor={anchor}
              >
                {formatShortDate(point.label)}
              </text>
            )
          })}

          {runs.map((run, index) => {
            if (run.length < 2) return null
            const first = run[0]!
            const last = run[run.length - 1]!
            const linePath = run.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(' ')
            const areaPath = `${linePath} L ${last.x.toFixed(2)} ${baseY.toFixed(2)} L ${first.x.toFixed(2)} ${baseY.toFixed(2)} Z`
            return (
              <g key={`run-${index}`}>
                <path className="trend-area-fill" d={areaPath} fill={`url(#${gradientId})`} />
                <polyline
                  className="trend-area-line"
                  fill="none"
                  stroke={color}
                  strokeWidth={2.2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={run.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' ')}
                />
              </g>
            )
          })}

          {runs.flat().map((p) => (
            <circle
              key={p.label}
              className="trend-area-dot"
              cx={p.x}
              cy={p.y}
              r={3.2}
              fill={color}
              stroke="#fff"
              strokeWidth={1.5}
            >
              <title>{`${formatShortDate(p.label)}: ${show(p.value, unit, statDigits)}`}</title>
            </circle>
          ))}
        </svg>

        <div className="trend-area-stats" aria-label={`${label} summary`}>
          <span className="trend-area-stat">
            <span className="trend-area-stat-label">Min</span>
            <strong>{show(minVal, unit, statDigits)}</strong>
          </span>
          <span className="trend-area-stat">
            <span className="trend-area-stat-label">Avg</span>
            <strong>{show(avgVal, unit, statDigits)}</strong>
          </span>
          <span className="trend-area-stat">
            <span className="trend-area-stat-label">Max</span>
            <strong>{show(maxVal, unit, statDigits)}</strong>
          </span>
        </div>

        <ol className="sr-only" aria-label={`${label} values`}>
          {points.map((point) => (
            <li key={point.label}>
              {point.label}: {show(point.value, unit, statDigits)}
            </li>
          ))}
        </ol>
      </figure>
    )
  }

  const values = points.map((p) => p.value).filter((v): v is number => v !== null)
  const max = Math.max(0, ...values)
  const min = Math.min(0, ...values)
  const span = max - min || 1
  const x = (i: number) => (points.length <= 1 ? WIDTH / 2 : PAD + (i * (WIDTH - 2 * PAD)) / (points.length - 1))
  const y = (v: number) => HEIGHT - PAD - ((v - min) / span) * (HEIGHT - 2 * PAD)

  const runs: Array<Array<{ x: number; y: number }>> = []
  let current: Array<{ x: number; y: number }> = []
  points.forEach((point, i) => {
    if (point.value === null) {
      if (current.length > 0) runs.push(current)
      current = []
      return
    }
    current.push({ x: x(i), y: y(point.value) })
  })
  if (current.length > 0) runs.push(current)

  return (
    <figure className="trend-chart">
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} width="100%" role="img" aria-label={`${label}, ${points.length} periods`}>
        {runs.map((run, index) =>
          run.length === 1 ? (
            <circle key={index} cx={run[0]!.x} cy={run[0]!.y} r={3} fill="currentColor" />
          ) : (
            <polyline
              key={index}
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              points={run.map((p) => `${p.x},${p.y}`).join(' ')}
            />
          ),
        )}
      </svg>
      <ol aria-label={`${label} values`}>
        {points.map((point) => (
          <li key={point.label}>
            {point.label}: {show(point.value, unit, fractionDigits)}
          </li>
        ))}
      </ol>
    </figure>
  )
}
