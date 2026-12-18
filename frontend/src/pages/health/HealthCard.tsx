import type { ReactNode } from 'react'
import { DashboardCard } from '../../ui/Card'
import { degradedCopy, healthConnectCta, type CardState } from '../../health/healthView'

/**
 * One health card. It shows the value only in the `value` and `zero` states. Every other state renders its
 * own copy (and the install or update call to action), so a degraded card never implies data exists.
 */
export function HealthCard({
  title,
  state,
  children,
  emptyText,
}: {
  title: string
  state: CardState
  children?: ReactNode
  emptyText: string
}) {
  const cta = healthConnectCta(state)
  return (
    <DashboardCard eyebrow="Health" title={title}>
      {state.kind === 'loading' && <p className="product-meta">Loading…</p>}
      {state.kind === 'value' && <p className="metric-value">{state.text}</p>}
      {state.kind === 'zero' && <p className="metric-value">0</p>}
      {state.kind === 'empty' && <p className="metric-value" aria-label="No data">—</p>}
      {state.kind === 'empty' && <p className="product-meta">{emptyText}</p>}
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
