import { useRef } from 'react'
import { IconCalendar, IconChevronDown, IconChevronLeft, IconChevronRight } from './v5Icons'

export function shiftIsoDate(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  dt.setUTCDate(dt.getUTCDate() + deltaDays)
  return dt.toISOString().slice(0, 10)
}

export function formatShortDateLabel(isoDate: string, todayIso?: string): string {
  const [y, m, d] = isoDate.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  const formatted = dt.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  })
  if (todayIso) {
    if (isoDate === todayIso) return `Today, ${formatted}`
    if (isoDate === shiftIsoDate(todayIso, -1)) return `Yesterday, ${formatted}`
    if (isoDate === shiftIsoDate(todayIso, 1)) return `Tomorrow, ${formatted}`
  }
  return formatted
}

export function formatWeekdayDateLabel(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  const weekday = dt.toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' })
  const day = dt.toLocaleDateString('en-GB', { day: 'numeric', timeZone: 'UTC' })
  const month = dt.toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' })
  return `${weekday}, ${day} ${month}`
}

export function formatDateRangeLabel(fromIso: string, toIso: string): string {
  const [fy, fm, fd] = fromIso.split('-').map(Number)
  const [ty, tm, td] = toIso.split('-').map(Number)
  const fDt = new Date(Date.UTC(fy, fm - 1, fd))
  const tDt = new Date(Date.UTC(ty, tm - 1, td))
  const fMonth = fDt.toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' })
  const tMonth = tDt.toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' })
  if (fy === ty && fm === tm) return `${fd} – ${td} ${tMonth}`
  return `${fd} ${fMonth} – ${td} ${tMonth}`
}

export function HeaderDatePill({
  date,
  onChange,
  maxDate,
  label,
  className = '',
}: {
  date: string
  onChange?: (nextDate: string) => void
  maxDate?: string
  label?: string
  className?: string
}) {
  const inputRef = useRef<HTMLInputElement | null>(null)
  const display = label ?? formatWeekdayDateLabel(date)
  const interactive = Boolean(onChange)

  return (
    <div className={`v5-header-date-pill ${className}`.trim()}>
      <button
        type="button"
        className="v5-header-date-btn"
        onClick={() => {
          if (!interactive) return
          const el = inputRef.current
          if (!el) return
          if (typeof el.showPicker === 'function') {
            try {
              el.showPicker()
              return
            } catch {
              // fallback to focus/click
            }
          }
          el.focus()
          el.click()
        }}
        disabled={!interactive}
        aria-label={`Change date (${display})`}
      >
        <IconCalendar className="v5-header-date-cal" />
        <span>{display}</span>
        {interactive && <IconChevronDown className="v5-header-date-chev" />}
      </button>
      {interactive && (
        <input
          ref={inputRef}
          type="date"
          className="sr-only"
          tabIndex={-1}
          value={date}
          max={maxDate}
          aria-label="Pick date"
          onChange={(e) => {
            if (e.target.value) onChange?.(e.target.value)
          }}
        />
      )}
    </div>
  )
}

export function DateControl({
  date,
  onChange,
  todayIso,
  maxDate,
  minDate,
  label,
  compact = false,
  className = '',
}: {
  date: string
  onChange: (nextDate: string) => void
  todayIso?: string
  maxDate?: string
  minDate?: string
  label?: string
  compact?: boolean
  className?: string
}) {
  const nextDate = shiftIsoDate(date, 1)
  const prevDate = shiftIsoDate(date, -1)
  const disableNext = maxDate != null && nextDate > maxDate
  const disablePrev = minDate != null && prevDate < minDate
  const displayLabel = label ?? formatShortDateLabel(date, todayIso)

  return (
    <div
      className={`v5-date-control ${compact ? 'v5-date-control--compact' : ''} ${className}`.trim()}
      role="group"
      aria-label="Date navigation"
    >
      <button
        type="button"
        className="v5-date-control-btn"
        onClick={() => onChange(prevDate)}
        disabled={disablePrev}
        aria-label="Previous day"
      >
        <IconChevronLeft />
      </button>
      <span className="v5-date-control-label" aria-live="polite">
        {displayLabel}
      </span>
      <button
        type="button"
        className="v5-date-control-btn"
        onClick={() => onChange(nextDate)}
        disabled={disableNext}
        aria-label="Next day"
      >
        <IconChevronRight />
      </button>
    </div>
  )
}
