import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { fetchExerciseById } from '../../api/trainingClient'
import { MuscleMap } from '../../components/training/MuscleMap'
import { formatEquipmentLabel } from '../../training/planDraftStore'
import { EXERCISE_ARTWORK } from '../../training/volume'
import {
  IconArrowLeft,
  IconMinus,
  IconPlus,
  IconTrendingUp,
} from '../../ui/v5/v5Icons'

export default function ExerciseDetailPage() {
  const { id = '' } = useParams()
  const navigate = useNavigate()

  const exerciseQuery = useQuery({
    queryKey: ['training', 'exercise', id],
    queryFn: () => fetchExerciseById(id),
    enabled: Boolean(id),
  })

  const ex = exerciseQuery.data
  const [sets, setSets] = useState<number | null>(null)
  const [reps, setReps] = useState<number | null>(null)
  const [restSec, setRestSec] = useState<number | null>(null)

  const effectiveSets = sets ?? ex?.defaults.sets ?? 3
  const effectiveReps = reps ?? ex?.defaults.reps ?? 8
  const effectiveRest = restSec ?? ex?.defaults.restSec ?? 90
  const artwork = ex ? EXERCISE_ARTWORK[ex.id] ?? null : null
  const primaryKeys = ex?.primary.mapKeys ?? []
  const secondaryKeys = ex ? ex.secondary.flatMap((s) => s.mapKeys) : []

  return (
    <main className="v5-domain-training v5-page--with-cta">
      <header className="v5-tr-detail-header">
        <button type="button" className="v5-circle-btn" aria-label="Back" onClick={() => navigate(-1)}>
          <IconArrowLeft />
        </button>
        <h1 className="v5-tr-detail-title">Exercise details</h1>
        <Link
          to={`/training/exercises/${encodeURIComponent(id)}/history`}
          className="v5-circle-btn"
          aria-label="Exercise history"
        >
          <IconTrendingUp />
        </Link>
      </header>

      {exerciseQuery.isLoading && <p className="v5-tr-row-sub">Loading exercise…</p>}
      {exerciseQuery.isError && (
        <div role="alert" className="v5-tr-card v5-tr-card--padded">
          <p className="error">Could not load exercise details.</p>
          <button type="button" className="btn btn-secondary btn-compact" onClick={() => void exerciseQuery.refetch()}>
            Try again
          </button>
        </div>
      )}

      {ex && (
        <>
          <h2 className="v5-tr-large-title">{ex.name}</h2>
          <p className="v5-tr-row-sub" style={{ margin: '4px 0 8px' }}>
            {formatEquipmentLabel(ex.equipment)} · {ex.loadMode === 'PER_HAND' ? 'Per hand' : ex.loadMode === 'BODYWEIGHT' ? 'Bodyweight' : 'Push day'}
          </p>

          {artwork && (
            <div className="v5-tr-hero-illus">
              <img src={artwork} alt={ex.name} />
            </div>
          )}

          {/* Muscle focus card with legend left of paired anatomy diagrams */}
          <section className="v5-tr-muscle-card" style={{ marginBottom: 12 }}>
            <div className="v5-tr-muscle-card-left">
              <h3>Muscle focus</h3>
              <div style={{ marginBottom: 12 }} data-testid="primary-muscle-legend">
                <span className="v5-tr-row-sub" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <span className="v5-tr-dot" style={{ background: 'var(--v5-training-primary-muscle)' }} />
                  Primary
                </span>
                <div style={{ fontWeight: 700, fontSize: 14, marginTop: 2, paddingLeft: 14 }}>
                  {ex.primary.label}
                </div>
              </div>
              {ex.secondary.length > 0 && (
                <div data-testid="secondary-muscle-legend">
                  <span className="v5-tr-row-sub" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <span className="v5-tr-dot" style={{ background: 'var(--v5-training-secondary-muscle)' }} />
                    Secondary
                  </span>
                  <div style={{ fontWeight: 700, fontSize: 14, marginTop: 2, paddingLeft: 14, lineHeight: 1.45, display: 'grid', gap: 2 }}>
                    {ex.secondary.map((s) => (
                      <span key={s.group}>{s.label}</span>
                    ))}
                  </div>
                </div>
              )}
            </div>
            <MuscleMap
              primaryKeys={primaryKeys}
              secondaryKeys={secondaryKeys}
              ariaLabel={`${ex.name} muscles: primary ${ex.primary.label}${ex.secondary.length ? `, secondary ${ex.secondary.map((s) => s.label).join(', ')}` : ''}`}
            />
          </section>

          {/* Defaults stepper card */}
          <section className="v5-tr-card" style={{ padding: '4px 17px' }}>
            <div className="v5-tr-stepper-row">
              <span>Sets</span>
              <div className="v5-tr-stepper-controls">
                <button type="button" className="v5-tr-stepper-btn" aria-label="Decrease sets" onClick={() => setSets(Math.max(1, effectiveSets - 1))}>
                  <IconMinus />
                </button>
                <span className="v5-tr-stepper-val">{effectiveSets}</span>
                <button type="button" className="v5-tr-stepper-btn" aria-label="Increase sets" onClick={() => setSets(Math.min(12, effectiveSets + 1))}>
                  <IconPlus />
                </button>
              </div>
            </div>
            <div className="v5-tr-stepper-row">
              <span>Reps per set</span>
              <div className="v5-tr-stepper-controls">
                <button type="button" className="v5-tr-stepper-btn" aria-label="Decrease reps" onClick={() => setReps(Math.max(1, effectiveReps - 1))}>
                  <IconMinus />
                </button>
                <span className="v5-tr-stepper-val">{effectiveReps}</span>
                <button type="button" className="v5-tr-stepper-btn" aria-label="Increase reps" onClick={() => setReps(Math.min(50, effectiveReps + 1))}>
                  <IconPlus />
                </button>
              </div>
            </div>
            <div className="v5-tr-stepper-row">
              <span>Rest between sets</span>
              <div className="v5-tr-stepper-controls">
                <button type="button" className="v5-tr-stepper-btn" aria-label="Decrease rest" onClick={() => setRestSec(Math.max(15, effectiveRest - 15))}>
                  <IconMinus />
                </button>
                <span className="v5-tr-stepper-val">{effectiveRest} s</span>
                <button type="button" className="v5-tr-stepper-btn" aria-label="Increase rest" onClick={() => setRestSec(Math.min(300, effectiveRest + 15))}>
                  <IconPlus />
                </button>
              </div>
            </div>
          </section>

          <div className="v5-fixed-cta-bar v5-fixed-cta-bar--training">
            <div className="v5-fixed-cta-inner">
              <button
                type="button"
                className="v5-primary-btn v5-primary-btn--training"
                onClick={() => navigate(-1)}
              >
                Save exercise
              </button>
            </div>
          </div>
        </>
      )}
    </main>
  )
}
