import type { ReactNode } from 'react'
import { DashboardCard } from '../../ui/Card'
import { degradedCopy, healthConnectCta, type CardState } from '../../health/healthView'

/** Shown when a fetch failed. A failed read is never the empty dash: it is not a day with no data. */
export const LOAD_ERROR_COPY = 'Could not load this from the server. It is not an empty day.'

/**
 * One health card. It shows the value only in the `value` and `zero` states. `error` shows the failure
 * with a retry; `empty` shows the dash. Every other state renders its own copy, so a degraded or failed
 * card never implies that data exists or does not.
 */
export function HealthCard({
  title,
  state,
  children,
  emptyText,
  onRetry,
}: {
  title: string
  state: CardState
  children?: ReactNode
  emptyText: string
  onRetry?: () => void
}) {
  const cta = healthConnectCta(state)
  return (
    <DashboardCard eyebrow="Health" title={title}>
      {state.kind === 'loading' && <p className="product-meta">Loading…</p>}
      {state.kind === 'value' && <p className="metric-value">{state.text}</p>}
      {state.kind === 'zero' && <p className="metric-value">0</p>}
      {state.kind === 'empty' && <p className="metric-value" aria-label="No data">—</p>}
      {state.kind === 'empty' && emptyText && <p className="product-meta">{emptyText}</p>}
      {state.kind === 'error' && (
        <>
          <p className="error">{LOAD_ERROR_COPY}</p>
          {onRetry && (
            <p>
              <button type="button" className="button-secondary" onClick={onRetry}>
                Try again
              </button>
            </p>
          )}
        </>
      )}
      {degradedCopy(state) && <p className="product-meta">{degradedCopy(state)}</p>}
      {cta && (
        <p>
          <a className="button-secondary" href={cta.href} target="_blank" rel="noreferrer">
            {cta.label}
          </a>
        </p>
      )}
      {children}
    </DashboardCard>
  )
}
