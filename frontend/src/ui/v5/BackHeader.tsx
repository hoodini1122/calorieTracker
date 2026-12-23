import type { ReactNode } from 'react'
import { useOriginBack } from '../../navigation/origin'
import { IconArrowLeft } from './v5Icons'

export function BackHeader({
  title,
  fallbackTo = '/health',
  onBack,
  right,
  backLabel = 'Back',
  className = '',
}: {
  title: ReactNode
  fallbackTo?: string
  onBack?: () => void
  right?: ReactNode
  backLabel?: string
  className?: string
}) {
  const goBack = useOriginBack(fallbackTo)

  return (
    <header className={`v5-back-header ${className}`.trim()}>
      <button
        type="button"
        className="v5-circle-btn"
        onClick={onBack ?? goBack}
        aria-label={backLabel}
      >
        <IconArrowLeft />
      </button>
      <h1 className="v5-back-header-title">{title}</h1>
      <div className="v5-back-header-right">{right}</div>
    </header>
  )
}
