import type { ReactNode } from 'react'

export type PrimaryActionTone = 'training' | 'nutrition' | 'sleep' | 'neutral'

export function FixedPrimaryAction({
  label,
  onClick,
  disabled = false,
  loading = false,
  tone = 'training',
  icon,
  secondary,
  className = '',
  type = 'button',
}: {
  label: string
  onClick?: () => void
  disabled?: boolean
  loading?: boolean
  tone?: PrimaryActionTone
  icon?: ReactNode
  secondary?: ReactNode
  className?: string
  type?: 'button' | 'submit'
}) {
  return (
    <div className={`v5-fixed-cta-bar ${className}`.trim()}>
      <div className="v5-fixed-cta-inner">
        {secondary}
        <button
          type={type}
          className={`v5-primary-btn v5-primary-btn--${tone}`}
          onClick={onClick}
          disabled={disabled || loading}
        >
          {icon}
          <span>{loading ? 'Saving…' : label}</span>
        </button>
      </div>
    </div>
  )
}
