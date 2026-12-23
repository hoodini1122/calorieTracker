import type { CSSProperties, ReactNode } from 'react'
import { ProgressBar } from './ProgressBar'

export function V5MetricCard({
  label,
  value,
  unit,
  subtext,
  progress,
  progressMax = 100,
  progressColor,
  accentColor,
  icon,
  onClick,
  className = '',
}: {
  label: string
  value: string
  unit?: string
  subtext?: string
  progress?: number
  progressMax?: number
  progressColor?: string
  accentColor?: string
  icon?: ReactNode
  onClick?: () => void
  className?: string
}) {
  const style = accentColor
    ? ({ '--v5-metric-accent': accentColor } as CSSProperties)
    : undefined

  const content = (
    <>
      <div className="v5-metric-card-top">
        <span className="v5-metric-card-label">{label}</span>
        {icon && (
          <span className="v5-metric-card-icon" aria-hidden="true">
            {icon}
          </span>
        )}
      </div>
      <div className="v5-metric-card-value-row">
        <strong className="v5-metric-card-value">{value}</strong>
        {unit && <span className="v5-metric-card-unit">{unit}</span>}
      </div>
      {subtext && <p className="v5-metric-card-sub">{subtext}</p>}
      {progress != null && Number.isFinite(progress) && (
        <ProgressBar
          value={progress}
          max={progressMax}
          label={label}
          color={progressColor ?? accentColor}
        />
      )}
    </>
  )

  if (onClick) {
    return (
      <button
        type="button"
        className={`v5-metric-card ${className}`.trim()}
        style={style}
        onClick={onClick}
      >
        {content}
      </button>
    )
  }

  return (
    <section className={`v5-metric-card ${className}`.trim()} style={style}>
      {content}
    </section>
  )
}
