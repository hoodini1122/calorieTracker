import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  fetchExercises,
  fetchPlanById,
  startSession,
} from '../../api/trainingClient'
import { MuscleMap } from '../../components/training/MuscleMap'
import { formatLocalDate } from '../../diary/formatDay'
import { useWorkout } from '../../training/workoutStore'
import { EXERCISE_ARTWORK, generateUuid } from '../../training/volume'
import {
  IconArrowLeft,
  IconChevronRight,
  IconDumbbell,
  IconPencil,
  IconPlay,
  IconTimer,
} from '../../ui/v5/v5Icons'

export default function WorkoutOverviewPage() {
  const { planId = '', workoutId = '' } = useParams()
  const navigate = useNavigate()
  const { loadSession } = useWorkout()
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const planQuery = useQuery({
    queryKey: ['training', 'plan', planId],
    queryFn: () => fetchPlanById(planId),
    enabled: Boolean(planId),
  })
  const exercisesQuery = useQuery({
    queryKey: ['training', 'exercises'],
    queryFn: () => fetchExercises(),
  })

  const plan = planQuery.data
  const workout =
    plan?.workouts.find((w) => w.id === workoutId) ??
    plan?.workouts[0] ??
    null
  const catalogue = exercisesQuery.data ?? []
  const byId = new Map(catalogue.map((e) => [e.id, e]))

  // Aggregate sets per primary muscle group for the Muscle focus card.
  const muscleTotals = new Map<string, { label: string; sets: number; mapKeys: string[] }>()
  for (const ex of workout?.exercises ?? []) {
    const meta = byId.get(ex.exerciseId)
    if (!meta) continue
    const prev = muscleTotals.get(meta.primary.group)
    if (prev) {
      prev.sets += ex.sets
    } else {
      muscleTotals.set(meta.primary.group, {
        label: meta.primary.label,
        sets: ex.sets,
        mapKeys: meta.primary.mapKeys,
      })
    }
  }
  const muscleList = [...muscleTotals.values()].sort((a, b) => b.sets - a.sets)
  const primaryKeys = muscleList.flatMap((m) => m.mapKeys)
  const totalSets = (workout?.exercises ?? []).reduce((s, e) => s + e.sets, 0)
  const estMin = workout?.estimatedMin ?? Math.max(20, (workout?.exercises.length ?? 0) * 9)

  async function handleStart() {
    if (!workout || starting) return
    setStarting(true)
    setError(null)
    try {
      const created = await startSession({
        id: generateUuid(),
        planWorkoutId: workout.id,
        name: null,
        startedAt: new Date().toISOString(),
        localDate: formatLocalDate(),
      })
      loadSession(created)
      navigate('/training/session')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start workout')
    } finally {
      setStarting(false)
    }
  }

  return (
    <main className="v5-domain-training v5-page--with-cta">
      <header className="v5-tr-detail-header">
        <Link to="/training" className="v5-circle-btn" aria-label="Back to training">
          <IconArrowLeft />
        </Link>
        <h1 className="v5-tr-detail-title">{plan?.name ?? 'Workout'}</h1>
        <Link
          to={`/training/plans/${encodeURIComponent(planId)}/workouts/${encodeURIComponent(workout?.id ?? workoutId)}/edit`}
          className="v5-circle-btn"
          aria-label="Edit workout"
        >
          <IconPencil />
        </Link>
      </header>

      {planQuery.isLoading && <p className="v5-tr-row-sub">Loading workout…</p>}
      {error && <p className="error" role="alert">{error}</p>}

      {workout && (
        <>
          <h2 className="v5-tr-large-title">{workout.name}</h2>
          <div className="v5-tr-meta-row">
            <IconDumbbell />
            <span>{workout.exercises.length} exercises</span>
            <span>·</span>
            <span>{totalSets} sets</span>
            <span>·</span>
            <IconTimer />
            <span>{estMin} min</span>
          </div>

          <section className="v5-tr-muscle-card" aria-label="Muscle focus">
            <div className="v5-tr-muscle-card-left">
              <h3>Muscle focus</h3>
              {muscleList.map((m) => (
                <div key={m.label} className="v5-tr-muscle-item">
                  <span className="v5-tr-muscle-item-label">
                    <span className="v5-tr-dot" style={{ background: 'var(--v5-training-primary-muscle)' }} />
                    {m.label}
                  </span>
                  <span className="v5-tr-muscle-item-count">{m.sets} sets</span>
                </div>
              ))}
            </div>
            <MuscleMap
              primaryKeys={primaryKeys}
              secondaryKeys={[]}
              ariaLabel={`Target muscles: ${muscleList.map((m) => m.label).join(', ')}`}
            />
          </section>

          <div className="v5-tr-section-head">
            <h2>Exercises</h2>
            <Link
              to={`/training/plans/${encodeURIComponent(planId)}/workouts/${encodeURIComponent(workout.id)}/edit`}
              className="v5-tr-section-link"
            >
              Edit workout
              <IconChevronRight />
            </Link>
          </div>

          <div className="v5-tr-card">
            {workout.exercises.map((ex) => {
              const meta = byId.get(ex.exerciseId)
              const thumb = EXERCISE_ARTWORK[ex.exerciseId] ?? null
              return (
                <Link
                  key={ex.id}
                  to={`/training/exercises/${encodeURIComponent(ex.exerciseId)}`}
                  className="v5-tr-ex-row"
                >
                  <span className="v5-exercise-thumb">
                    {thumb ? <img src={thumb} alt="" /> : <strong>{(meta?.name ?? ex.exerciseId).slice(0, 1)}</strong>}
                  </span>
                  <span className="v5-tr-row-copy">
                    <span className="v5-tr-row-title">{meta?.name ?? ex.exerciseId}</span>
                    <span className="v5-tr-row-sub">
                      {meta?.primary.label ?? ''} · {ex.sets} × {ex.reps} reps
                    </span>
                  </span>
                  <IconChevronRight className="v5-tr-row-chevron" />
                </Link>
              )
            })}
          </div>

          <div className="v5-fixed-cta-bar v5-fixed-cta-bar--training">
            <div className="v5-fixed-cta-inner">
              <button
                type="button"
                className="v5-primary-btn v5-primary-btn--training"
                disabled={starting}
                onClick={() => void handleStart()}
              >
                <IconPlay />
                {starting ? 'Starting…' : 'Start workout'}
              </button>
            </div>
          </div>
        </>
      )}
    </main>
  )
}
