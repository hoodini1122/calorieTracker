import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { IconChevronRight } from './v5Icons'

export function ListGroup({
  children,
  className = '',
}: {
  children: ReactNode
  className?: string
}) {
  return <div className={`v5-list ${className}`.trim()}>{children}</div>
}

export function ListRow({
  leading,
  title,
  subtitle,
  trailing,
  chevron = false,
  onClick,
  to,
  state,
  className = '',
  ariaLabel,
}: {
  leading?: ReactNode
  title: ReactNode
  subtitle?: ReactNode
  trailing?: ReactNode
  chevron?: boolean
  onClick?: () => void
  to?: string
  state?: unknown
  className?: string
  ariaLabel?: string
}) {
  const inner = (
    <>
      {leading && <span className="v5-list-row-leading">{leading}</span>}
      <span className="v5-list-row-copy">
        <span className="v5-list-row-title">{title}</span>
        {subtitle && <span className="v5-list-row-subtitle">{subtitle}</span>}
      </span>
      {(trailing || chevron) && (
        <span className="v5-list-row-trailing">
          {trailing}
          {chevron && <IconChevronRight />}
        </span>
      )}
    </>
  )

  if (to) {
    return (
      <Link
        to={to}
        state={state}
        className={`v5-list-row ${className}`.trim()}
        aria-label={ariaLabel}
      >
        {inner}
      </Link>
    )
  }

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={`v5-list-row ${className}`.trim()}
        aria-label={ariaLabel}
      >
        {inner}
      </button>
    )
  }

  return (
    <div className={`v5-list-row ${className}`.trim()} aria-label={ariaLabel}>
      {inner}
    </div>
  )
}
