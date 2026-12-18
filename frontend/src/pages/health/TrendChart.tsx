import type { TrendPoint } from '../../health/trends'

const WIDTH = 300
const HEIGHT = 110
const PAD = 10

function show(value: number | null, unit: string): string {
  if (value === null) return 'No data'
  const number = new Intl.NumberFormat('en', { maximumFractionDigits: 0 }).format(value)
  return unit ? `${number} ${unit}` : number
}

/**
 * A line chart with gaps. A null point breaks the line, so a day with no data is a visible gap, and a zero
 * is drawn at zero. The values are also listed in text, so the chart is readable without the drawing.
 */
export function TrendChart({ label, unit, points }: { label: string; unit: string; points: TrendPoint[] }) {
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
            {point.label}: {show(point.value, unit)}
          </li>
        ))}
      </ol>
    </figure>
  )
}
