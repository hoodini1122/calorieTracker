import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  fetchExercises,
  fetchPlanById,
  updatePlan,
  type SavePlanInput,
} from '../../api/trainingClient'
import {
  EXERCISE_ARTWORK,
  generateUuid,
} from '../../training/volume'

const FULL_WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
import {
  IconArrowLeft,
  IconCalendar,
  IconChevronRight,
  IconGripVertical,
  IconMoreHorizontal,
  IconPencil,
  IconPlus,
} from '../../ui/v5/v5Icons'

export default function WorkoutEditorPage() {
  const { planId = '', workoutId = '' } = useParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const planQuery = useQuery({
    queryKey: ['training', 'plan', planId],
    queryFn: () => fetchPlanById(planId),
    enabled: Boolean(planId),
  })
  const exercisesQuery = useQuery({
    queryKey: ['training', 'exercises'],
    queryFn: () => fetchExercises(),
  })

  const [workoutName, setWorkoutName] = useState('')
  const [items, setItems] = useState<Array<{ id: string; exerciseId: string; sets: number; reps: number; restSec: number; targetKg: number | null }>>([])
  const [menuId, setMenuId] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [hydrated, setHydrated] = useState(false)

  const plan = planQuery.data
  const sourceWorkout = plan?.workouts.find((w) => w.id === workoutId) ?? plan?.workouts[0] ?? null

  useEffect(() => {
    if (sourceWorkout && !hydrated) {
      setHydrated(true)
      setWorkoutName(sourceWorkout.name)
      setItems(sourceWorkout.exercises.map((e) => ({ ...e })))
    }
  }, [sourceWorkout, hydrated])

  const byId = new Map((exercisesQuery.data ?? []).map((e) => [e.id, e]))
  const totalSets = items.reduce((s, e) => s + e.sets, 0)
  const estMin = Math.max(15, items.length * 9)

  function moveItem(idx: number, delta: -1 | 1) {
    setItems((prev) => {
      const target = idx + delta
      if (target < 0 || target >= prev.length) return prev
      const next = [...prev]
      const [moved] = next.splice(idx, 1)
      next.splice(target, 0, moved)
      return next
    })
    setMenuId(null)
  }

  function removeItem(idx: number) {
    setItems((prev) => prev.filter((_, i) => i !== idx))
    setMenuId(null)
  }

  async function handleSave() {
    if (!plan || !sourceWorkout) return
    setSaving(true)
    setError(null)
    const payload: SavePlanInput = {
      id: plan.id,
      saveId: generateUuid(),
      version: plan.version,
      name: plan.name,
      startDate: plan.startDate,
      durationWeeks: plan.durationWeeks,
      workouts: plan.workouts.map((w) =>
        w.id === sourceWorkout.id
          ? { id: w.id, dayOfWeek: w.dayOfWeek, name: workoutName.trim() || w.name, exercises: items }
          : { id: w.id, dayOfWeek: w.dayOfWeek, name: w.name, exercises: w.exercises },
      ),
    }
    try {
      await updatePlan(plan.id, payload)
      await queryClient.invalidateQueries({ queryKey: ['training', 'plan', plan.id] })
      await queryClient.invalidateQueries({ queryKey: ['training', 'plans'] })
      navigate(`/training/plans/${encodeURIComponent(plan.id)}/workouts/${encodeURIComponent(sourceWorkout.id)}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save workout')
    } finally {
      setSaving(false)
    }
  }

  return (
    <main className="v5-domain-training v5-page--with-cta">
      <header className="v5-tr-detail-header">
        <Link
          to={plan && sourceWorkout ? `/training/plans/${plan.id}/workouts/${sourceWorkout.id}` : '/training'}
          className="v5-circle-btn"
          aria-label="Back to workout"
        >
          <IconArrowLeft />
        </Link>
        <h1 className="v5-tr-detail-title">Edit workout</h1>
        <button type="button" className="v5-circle-btn" aria-label="More options">
          <IconMoreHorizontal />
        </button>
      </header>

      {error && <p className="error" role="alert">{error}</p>}

      <section className="v5-tr-card" style={{ padding: '14px 17px 6px', marginTop: 6 }}>
        <div className="v5-tr-name-block">
          <div style={{ flex: 1, minWidth: 0 }}>
            <label htmlFor="wo-name" className="v5-tr-row-sub" style={{ display: 'block', marginBottom: 2 }}>
              Workout name
            </label>
            <input
              id="wo-name"
              className="v5-tr-inline-input"
              value={workoutName}
              onChange={(e) => setWorkoutName(e.target.value)}
            />
          </div>
          <span className="v5-tr-pencil-icon" aria-hidden="true">
            <IconPencil />
          </span>
        </div>
        <div className="v5-tr-form-row">
          <span className="v5-tr-form-label">
            <IconCalendar />
            {sourceWorkout ? (FULL_WEEKDAYS[sourceWorkout.dayOfWeek - 1] ?? 'Day') : 'Day'}
          </span>
          <Link
            to={plan ? `/training/plans/${plan.id}` : '/training'}
            className="v5-tr-section-link"
          >
            {plan?.name ?? 'Plan'}
            <IconChevronRight />
          </Link>
        </div>
      </section>

      <div className="v5-tr-section-head">
        <h2>Exercises</h2>
        <span className="v5-tr-row-sub">
          {totalSets} sets · {estMin} min
        </span>
      </div>

      <div className="v5-tr-card">
        {items.map((ex, idx) => {
          const meta = byId.get(ex.exerciseId)
          const thumb = EXERCISE_ARTWORK[ex.exerciseId] ?? null
          return (
            <div key={ex.id} className="v5-tr-ex-row v5-tr-ex-row--edit" style={{ flexWrap: 'wrap' }}>
              <span className="v5-tr-grip" aria-hidden="true">
                <IconGripVertical />
              </span>
              <span className="v5-exercise-thumb">
                {thumb ? <img src={thumb} alt="" /> : <strong>{(meta?.name ?? ex.exerciseId).slice(0, 1)}</strong>}
              </span>
              <span className="v5-tr-row-copy">
                <span className="v5-tr-row-title">{meta?.name ?? ex.exerciseId}</span>
                <span className="v5-tr-row-sub">
                  {meta?.primary.label ?? ''} · {ex.sets} × {ex.reps} reps · {ex.restSec}s
                </span>
              </span>
              <button
                type="button"
                className="v5-tr-text-btn"
                aria-label={`Options for ${meta?.name ?? ex.exerciseId}`}
                onClick={() => setMenuId(menuId === ex.id ? null : ex.id)}
              >
                <IconMoreHorizontal />
              </button>
              {menuId === ex.id && (
                <div style={{ width: '100%', display: 'flex', gap: 6, justifyContent: 'flex-end', paddingTop: 4 }}>
                  <button type="button" className="v5-filter-chip" disabled={idx === 0} onClick={() => moveItem(idx, -1)}>Up</button>
                  <button type="button" className="v5-filter-chip" disabled={idx === items.length - 1} onClick={() => moveItem(idx, 1)}>Down</button>
                  <button type="button" className="v5-filter-chip" onClick={() => removeItem(idx)}>Remove</button>
                </div>
              )}
            </div>
          )
        })}
      </div>

      <Link to="/training/exercises" className="v5-tr-outline-btn">
        <IconPlus />
        Add exercise
      </Link>

      <div className="v5-fixed-cta-bar v5-fixed-cta-bar--training">
        <div className="v5-fixed-cta-inner">
          <button
            type="button"
            className="v5-primary-btn v5-primary-btn--training"
            disabled={saving}
            onClick={() => void handleSave()}
          >
            {saving ? 'Saving…' : 'Save workout'}
          </button>
        </div>
      </div>
    </main>
  )
}
