import type { CSSProperties } from 'react'

export function ProgressBar({
  value,
  max = 100,
  label,
  color,
  height,
  markerValue,
  markerLabel,
  className = '',
}: {
  value: number
  max?: number
  label: string
  color?: string
  height?: number
  markerValue?: number | null
  markerLabel?: string
  className?: string
}) {
  const safeMax = Number.isFinite(max) && max > 0 ? max : 100
  const rawPct = Number.isFinite(value) ? (value / safeMax) * 100 : 0
  const clampedPct = Math.max(0, Math.min(100, rawPct))
  const displayPct = Math.round(clampedPct * 100) / 100

  const markerPct =
    markerValue != null && Number.isFinite(markerValue)
      ? Math.max(0, Math.min(100, (markerValue / safeMax) * 100))
      : null

  const trackStyle: CSSProperties = {
    ...(height != null ? { height: `${height}px` } : {}),
  }

  const fillStyle: CSSProperties = {
    width: `${clampedPct}%`,
    ...(color ? { '--v5-progress-color': color } : {}),
  } as CSSProperties

  return (
    <div
      className={`v5-progress-track ${className}`.trim()}
      style={trackStyle}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={safeMax}
      aria-valuenow={Math.round(Math.max(0, Math.min(safeMax, value)) * 100) / 100}
      aria-valuetext={`${displayPct}%`}
    >
      <div className="v5-progress-fill" style={fillStyle} />
      {markerPct != null && (
        <span
          className="v5-progress-marker"
          style={{ left: `${markerPct}%` }}
          title={markerLabel}
          data-testid="progress-marker"
        />
      )}
    </div>
  )
}
