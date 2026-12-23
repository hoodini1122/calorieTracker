import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { fetchPlans, fetchTrainingCoverage } from '../../api/trainingClient'
import { MuscleMap } from '../../components/training/MuscleMap'
import { formatLocalDate } from '../../diary/formatDay'
import { coverageBand, mondayOfWeek, MUSCLE_GROUP_META, weekdayLabel } from '../../training/volume'
import { ListGroup, ListRow, SegmentedSelector } from '../../ui/v5'
import { IconArrowLeft, IconChevronRight, IconPencil } from '../../ui/v5/v5Icons'

type ViewTab = 'schedule' | 'muscles'
type CoverageMode = 'planned' | 'completed'

function bandColor(sets: number): string {
  const b = coverageBand(sets)
  if (b >= 3) return 'var(--v5-training-weekly-3)'
  if (b === 2) return 'var(--v5-training-weekly-2)'
  return 'var(--v5-training-weekly-1)'
}

export default function WeeklyCoveragePage() {
  const [searchParams] = useSearchParams()
  const weekStart = searchParams.get('weekStart') || mondayOfWeek(formatLocalDate())
  const requestedPlanId = searchParams.get('planId')
  const [viewTab, setViewTab] = useState<ViewTab>('muscles')
  const [mode, setMode] = useState<CoverageMode>('planned')

  const coverageQuery = useQuery({
    queryKey: ['training', 'coverage', weekStart],
    queryFn: () => fetchTrainingCoverage(weekStart),
  })
  const plansQuery = useQuery({
    queryKey: ['training', 'plans'],
    queryFn: fetchPlans,
  })

  const data = coverageQuery.data
  const plans = plansQuery.data ?? []
  const activePlan =
    plans.find((p) => p.id === (requestedPlanId || data?.planId)) ??
    plans.find((p) => p.active) ??
    plans[0] ??
    null

  const heatByKey = useMemo(() => {
    const map: Record<string, 0 | 1 | 2 | 3> = {}
    if (!data) return map
    for (const row of data.groups) {
      const sets = mode === 'planned' ? row.plannedSets : row.completedSets
      const band = coverageBand(sets)
      const keys = MUSCLE_GROUP_META[row.group]?.mapKeys ?? []
      for (const k of keys) {
        map[k] = Math.max(map[k] ?? 0, band) as 0 | 1 | 2 | 3
      }
    }
    return map
  }, [data, mode])

  const maxSets = Math.max(12, ...(data?.groups ?? []).map((g) => mode === 'planned' ? g.plannedSets : g.completedSets))
  const sortedGroups = useMemo(() => {
    if (!data) return []
    return [...data.groups].sort((a, b) => {
      const va = mode === 'planned' ? a.plannedSets : a.completedSets
      const vb = mode === 'planned' ? b.plannedSets : b.completedSets
      return vb - va
    })
  }, [data, mode])

  return (
    <main className="v5-domain-training">
      <div style={{ minHeight: 'calc(100vh - 28px)' }}>
        <header className="v5-tr-detail-header">
          <Link to="/training" className="v5-circle-btn" aria-label="Back to training">
            <IconArrowLeft />
          </Link>
          <h1 className="v5-tr-detail-title">Plan overview</h1>
          <Link
            to={activePlan ? `/training/plans/${encodeURIComponent(activePlan.id)}` : '/training/plans/new'}
            className="v5-circle-btn"
            aria-label="Edit plan"
          >
            <IconPencil />
          </Link>
        </header>

        <h2 className="v5-tr-large-title">{activePlan?.name ?? 'Weekly coverage'}</h2>
        <p className="v5-tr-row-sub" style={{ margin: '4px 0 14px' }}>
          {activePlan
            ? `${activePlan.summary.daysPerWeek} days a week · ${activePlan.summary.exerciseCount} exercises · ${data?.plannedTotal ?? activePlan.summary.setCount} sets`
            : `Week starting ${weekStart}`}
        </p>

        <div style={{ marginBottom: 14 }}>
          <SegmentedSelector
            ariaLabel="Overview view"
            value={viewTab}
            onChange={setViewTab}
            options={[
              { value: 'schedule', label: 'Schedule' },
              { value: 'muscles', label: 'Muscles' },
            ]}
          />
        </div>

        {coverageQuery.isLoading && <p className="v5-tr-row-sub">Loading coverage…</p>}
        {coverageQuery.isError && <p className="error">Could not load weekly coverage.</p>}

        {data && viewTab === 'muscles' && (
          <>
            <section className="v5-tr-card v5-tr-card--padded">
              <div className="v5-muscle-map-pair--large">
                <MuscleMap
                  heatByKey={heatByKey}
                  ariaLabel={`Weekly ${mode} muscle coverage map`}
                  legend={
                    <>
                      <span>
                        <span className="v5-muscle-swatch" style={{ background: 'var(--v5-training-weekly-1)' }} />
                        3 sets
                      </span>
                      <span>
                        <span className="v5-muscle-swatch" style={{ background: 'var(--v5-training-weekly-2)' }} />
                        6 sets
                      </span>
                      <span>
                        <span className="v5-muscle-swatch" style={{ background: 'var(--v5-training-weekly-3)' }} />
                        9+ sets
                      </span>
                    </>
                  }
                />
              </div>
            </section>

            <div className="v5-tr-section-head">
              <h2>Weekly sets</h2>
              <span className="v5-tr-row-sub">Primary muscles</span>
            </div>

            <div className="v5-tr-card v5-tr-card--padded" style={{ padding: '8px 17px' }}>
              {sortedGroups.map((row) => {
                const sets = mode === 'planned' ? row.plannedSets : row.completedSets
                const pct = Math.max(sets > 0 ? 6 : 0, Math.round((sets / maxSets) * 100))
                return (
                  <div
                    key={row.group}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '88px 1fr 24px',
                      alignItems: 'center',
                      gap: 10,
                      minHeight: 30,
                      fontSize: 13.5,
                    }}
                  >
                    <span style={{ fontWeight: 550 }}>{MUSCLE_GROUP_META[row.group]?.label ?? row.group}</span>
                    <div className="v5-tr-bar-track" style={{ height: 8 }}>
                      <div
                        className="v5-tr-bar-fill"
                        style={{ width: `${pct}%`, background: bandColor(sets) }}
                      />
                    </div>
                    <strong style={{ textAlign: 'right', fontSize: 13.5 }}>{sets}</strong>
                  </div>
                )
              })}
            </div>
          </>
        )}

        {activePlan && viewTab === 'schedule' && (
          <div className="v5-tr-card">
            {activePlan.workouts.map((w) => (
              <Link
                key={w.id}
                to={`/training/plans/${encodeURIComponent(activePlan.id)}/workouts/${encodeURIComponent(w.id)}`}
                className="v5-tr-plan-row"
              >
                <span className="v5-tr-day-badge">
                  {weekdayLabel(w.dayOfWeek).slice(0, 3)}
                </span>
                <span className="v5-tr-row-copy">
                  <span className="v5-tr-row-title">{w.name}</span>
                  <span className="v5-tr-row-sub">
                    {w.exercises.length} exercises · {w.estimatedMin ?? 45} min
                  </span>
                </span>
                <IconChevronRight className="v5-tr-row-chevron" />
              </Link>
            ))}
          </div>
        )}
      </div>

      {/* Below the fold: completed vs planned totals toggle (preserves separate real data) */}
      {data && (
        <section className="v5-tr-card v5-tr-card--padded" style={{ marginTop: 24, display: 'grid', gap: 12 }}>
          <SegmentedSelector
            ariaLabel="Coverage mode"
            value={mode}
            onChange={setMode}
            options={[
              { value: 'planned', label: 'Planned' },
              { value: 'completed', label: 'Completed' },
            ]}
          />
          <div style={{ display: 'flex', justifyContent: 'space-around', textAlign: 'center' }}>
            <div>
              <span className="v5-metric-card-label">Planned primary sets</span>
              <p className="v5-metric-card-value" style={{ margin: '4px 0 0' }} data-testid="coverage-planned-total">
                {data.plannedTotal}
              </p>
            </div>
            <div>
              <span className="v5-metric-card-label">Completed sets</span>
              <p className="v5-metric-card-value" style={{ margin: '4px 0 0' }} data-testid="coverage-completed-total">
                {data.completedTotal}
              </p>
            </div>
          </div>
          <ListGroup>
            {data.groups.map((row) => (
              <ListRow
                key={`tot-${row.group}`}
                title={MUSCLE_GROUP_META[row.group]?.label ?? row.group}
                subtitle={`Planned ${row.plannedSets} · Completed ${row.completedSets}`}
                trailing={`${mode === 'planned' ? row.plannedSets : row.completedSets} sets`}
              />
            ))}
          </ListGroup>
        </section>
      )}
    </main>
  )
}
