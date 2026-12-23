import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from 'react-router-dom'
import { fetchExercises } from '../../api/trainingClient'
import { buildOriginState } from '../../navigation/origin'
import { formatEquipmentLabel } from '../../training/planDraftStore'
import { useWorkout } from '../../training/workoutStore'
import {
  completedSetsCount,
  EXERCISE_ARTWORK,
  exerciseSubtotalKg,
  formatKg,
} from '../../training/volume'
import {
  IconArrowRight,
  IconCheck,
  IconChevronDown,
  IconInfo,
  IconPlus,
  IconSkipForward,
  IconTimer,
} from '../../ui/v5/v5Icons'

function formatTimer(seconds: number): string {
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

function formatElapsed(startedAtIso: string, nowMs: number): string {
  const startMs = Date.parse(startedAtIso)
  if (!Number.isFinite(startMs)) return '00:00'
  const sec = Math.max(0, Math.floor((nowMs - startMs) / 1000))
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

export default function ActiveWorkoutPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const {
    session,
    restTimer,
    restRemainingSec,
    finishing,
    saveError,
    validationError,
    updateSet,
    toggleSetComplete,
    addSet,
    addExerciseToSession,
    addRestSeconds,
    skipRest,
    finishActiveSession,
    discardActiveSession,
  } = useWorkout()
  const [finishError, setFinishError] = useState<string | null>(null)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [activeIdx, setActiveIdx] = useState(0)
  const [nowMs, setNowMs] = useState(() => Date.now())

  useEffect(() => {
    if (!session) return
    const id = window.setInterval(() => setNowMs(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [session?.id])

  const exercisesQuery = useQuery({
    queryKey: ['training', 'exercises'],
    queryFn: () => fetchExercises(),
  })
  const catalogue = exercisesQuery.data ?? []
  const byId = new Map(catalogue.map((e) => [e.id, e]))

  if (!session) {
    return (
      <main className="v5-domain-training">
        <header className="v5-tr-detail-header">
          <Link to="/training" className="v5-circle-btn" aria-label="Back to training">
            <IconChevronDown />
          </Link>
          <h1 className="v5-tr-detail-title">Workout</h1>
          <span style={{ width: 40 }} aria-hidden="true" />
        </header>
        <section className="v5-tr-card v5-tr-card--padded" style={{ marginTop: 12 }}>
          <p className="v5-tr-row-sub" style={{ marginTop: 0 }}>No workout is currently in progress.</p>
          <button
            type="button"
            className="v5-primary-btn v5-primary-btn--training"
            style={{ width: '100%' }}
            onClick={() => navigate('/training')}
          >
            Back to Training
          </button>
        </section>
      </main>
    )
  }

  const clampedIdx = Math.min(activeIdx, Math.max(0, session.exercises.length - 1))
  const activeEx = session.exercises[clampedIdx]
  const exMeta = activeEx ? byId.get(activeEx.exerciseId) : undefined
  const displayName = exMeta?.name ?? activeEx?.exerciseId ?? 'Exercise'
  const artwork = activeEx ? EXERCISE_ARTWORK[activeEx.exerciseId] ?? null : null
  const totalCompleted = completedSetsCount(session.exercises)
  const isLastEx = clampedIdx >= session.exercises.length - 1

  const restPct = restTimer && restTimer.durationSec
    ? Math.max(0, Math.min(1, restRemainingSec / restTimer.durationSec))
    : 0.55
  const ringC = 2 * Math.PI * 19

  async function handleFinish() {
    setFinishError(null)
    try {
      const finished = await finishActiveSession()
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['training', 'weeks'] }),
        queryClient.invalidateQueries({ queryKey: ['training', 'coverage'] }),
        queryClient.invalidateQueries({ queryKey: ['training', 'history'] }),
      ])
      navigate(`/training/summary/${finished.id}`, { state: { summarySession: finished } })
    } catch (err) {
      setFinishError(err instanceof Error ? err.message : 'Could not finish workout')
    }
  }

  async function handleDiscard() {
    await discardActiveSession()
    navigate('/training')
  }

  return (
    <main className="v5-domain-training v5-page--with-cta">
      <header className="v5-tr-detail-header">
        <Link to="/training" className="v5-circle-btn" aria-label="Collapse workout">
          <IconChevronDown />
        </Link>
        <h1 className="v5-tr-detail-title">{session.name}</h1>
        <button
          type="button"
          className="v5-tr-finish-pill"
          disabled={finishing || totalCompleted === 0}
          onClick={() => void handleFinish()}
        >
          {finishing ? 'Saving…' : 'Finish'}
        </button>
      </header>

      {/* Segmented exercise progress bar */}
      <div
        className="v5-tr-progress-segments"
        style={{ gridTemplateColumns: `repeat(${Math.max(1, session.exercises.length)}, minmax(0, 1fr))` }}
      >
        {session.exercises.map((ex, i) => {
          const allDone = ex.sets.length > 0 && ex.sets.every((s) => Boolean(s.completedAt))
          return (
            <button
              key={ex.id}
              type="button"
              aria-label={`Exercise ${i + 1}`}
              onClick={() => setActiveIdx(i)}
              style={{ border: 0, padding: 0, background: 'transparent', cursor: 'pointer' }}
            >
              <div className={`v5-tr-progress-seg ${allDone ? 'is-done' : i === clampedIdx ? 'is-active' : ''}`.trim()} />
            </button>
          )
        })}
      </div>

      {validationError && (
        <p className="error" role="alert" data-testid="set-validation-error">
          {validationError}
        </p>
      )}
      {(saveError || finishError) && (
        <p className="error" role="alert">
          {finishError ?? `Sync warning: ${saveError} (saved locally)`}
        </p>
      )}

      {activeEx && (
        <section data-exercise-id={activeEx.exerciseId}>
          <div className="v5-tr-ex-kicker-row">
            <span>EXERCISE {clampedIdx + 1} OF {session.exercises.length}</span>
            <span className="v5-tr-ex-elapsed" data-testid="workout-elapsed">
              <IconTimer />
              {formatElapsed(session.startedAt, nowMs)}
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 }}>
            <div>
              <h2 className="v5-tr-large-title" style={{ marginTop: 2 }}>
                <Link
                  to={`/training/exercises/${activeEx.exerciseId}`}
                  state={buildOriginState('/training/session')}
                  style={{ color: 'inherit', textDecoration: 'none' }}
                >
                  {displayName}
                </Link>
              </h2>
              <p className="v5-tr-row-sub" style={{ margin: '4px 0 0' }}>
                {exMeta ? `${exMeta.primary.label} · ${formatEquipmentLabel(exMeta.equipment)}` : activeEx.loadMode}
                <span data-testid={`subtotal-${activeEx.exerciseId}`} className="sr-only">
                  {formatKg(exerciseSubtotalKg(activeEx))} kg
                </span>
              </p>
            </div>
            <Link
              to={`/training/exercises/${activeEx.exerciseId}`}
              state={buildOriginState('/training/session')}
              className="v5-tr-circle-btn"
              aria-label={`Details for ${displayName}`}
              style={{ marginTop: 6 }}
            >
              <IconInfo />
            </Link>
          </div>

          {artwork && (
            <div className="v5-tr-hero-illus">
              <img src={artwork} alt={displayName} />
            </div>
          )}

          {/* Sets card */}
          <div className="v5-tr-card v5-tr-card--padded" style={{ padding: '12px 14px 12px' }}>
            <div className="v5-set-grid v5-set-head">
              <span>Set</span>
              <span>Previous</span>
              <span>{activeEx.loadMode === 'PER_HAND' ? 'kg/h' : 'kg'}</span>
              <span>Reps</span>
              <span>✓</span>
            </div>

            {activeEx.sets.map((s, idx) => {
              const done = Boolean(s.completedAt)
              const prevSet = activeEx.previousSets?.[idx] ?? null
              return (
                <div
                  key={s.id}
                  className={`v5-set-grid ${done ? 'is-done' : ''}`.trim()}
                  data-set-row={`${activeEx.exerciseId}-${idx + 1}`}
                >
                  <span style={{ fontWeight: 700, fontSize: 14 }}>{idx + 1}</span>
                  <span className="v5-set-prev">
                    {prevSet && prevSet.kg != null && prevSet.reps != null
                      ? `${prevSet.kg} × ${prevSet.reps}`
                      : '—'}
                  </span>
                  <input
                    type="number"
                    min={0}
                    step="0.5"
                    className="v5-set-field"
                    aria-label={`${displayName} set ${idx + 1} weight`}
                    value={s.kg ?? ''}
                    onChange={(e) =>
                      updateSet(activeEx.id, s.id, {
                        kg: e.target.value === '' ? null : Number(e.target.value),
                      })
                    }
                  />
                  <input
                    type="number"
                    min={0}
                    step="1"
                    className="v5-set-field"
                    aria-label={`${displayName} set ${idx + 1} reps`}
                    value={s.reps ?? ''}
                    onChange={(e) =>
                      updateSet(activeEx.id, s.id, {
                        reps: e.target.value === '' ? null : Number(e.target.value),
                      })
                    }
                  />
                  <button
                    type="button"
                    className="v5-set-check"
                    aria-pressed={done}
                    aria-label={
                      done
                        ? `Undo ${displayName} set ${idx + 1}`
                        : `Complete ${displayName} set ${idx + 1}`
                    }
                    onClick={() => toggleSetComplete(activeEx.id, s.id)}
                  >
                    <IconCheck />
                  </button>
                </div>
              )
            })}

            <button
              type="button"
              className="v5-tr-add-set-btn"
              onClick={() => addSet(activeEx.id)}
            >
              <IconPlus />
              Add set
            </button>
          </div>
        </section>
      )}

      {/* Rest timer strip (live when running) */}
      {restTimer && restRemainingSec > 0 && (
        <section className="v5-rest-timer" aria-label="Rest timer" data-testid="rest-timer">
          <div className="v5-rest-timer-left">
            <div className="v5-rest-timer-ring" aria-hidden="true">
              <svg className="ring" viewBox="0 0 44 44">
                <circle cx="22" cy="22" r="19" fill="none" stroke="rgba(255,255,255,0.16)" strokeWidth="3.5" />
                <circle
                  cx="22"
                  cy="22"
                  r="19"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="3.5"
                  strokeLinecap="round"
                  strokeDasharray={ringC}
                  strokeDashoffset={ringC * (1 - restPct)}
                />
              </svg>
              <IconTimer className="glyph" />
            </div>
            <div>
              <span style={{ fontSize: 11.5, color: 'rgba(255,255,255,0.68)', display: 'block' }}>Rest timer</span>
              <span className="v5-rest-timer-val" data-testid="rest-timer-remaining">
                {formatTimer(restRemainingSec)}
              </span>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="v5-rest-timer-btn" onClick={() => addRestSeconds(15)}>
              +15s
            </button>
            <button type="button" className="v5-rest-timer-btn v5-rest-timer-btn--skip" onClick={skipRest}>
              Skip
              <IconSkipForward />
            </button>
          </div>
        </section>
      )}

      {/* Below the fold: add exercise picker + discard workout */}
      <div style={{ marginTop: 140, display: 'grid', gap: 10 }}>
        <button
          type="button"
          className="v5-tr-outline-btn"
          onClick={() => setPickerOpen((open) => !open)}
        >
          <IconPlus />
          {pickerOpen ? 'Hide exercise picker' : 'Add exercise'}
        </button>
        {pickerOpen && (
          <div className="v5-tr-card" style={{ padding: '8px 12px' }}>
            {catalogue.map((ex) => (
              <button
                key={ex.id}
                type="button"
                className="v5-tr-ex-row"
                style={{ width: '100%', border: 0, background: 'transparent', textAlign: 'left', cursor: 'pointer' }}
                onClick={() => {
                  addExerciseToSession(ex)
                  setPickerOpen(false)
                }}
              >
                <span className="v5-tr-row-copy">
                  <span className="v5-tr-row-title">{ex.name}</span>
                  <span className="v5-tr-row-sub">
                    {ex.primary.label} · {formatEquipmentLabel(ex.equipment)}
                  </span>
                </span>
              </button>
            ))}
          </div>
        )}
        <button
          type="button"
          className="btn btn-secondary btn-compact"
          style={{ justifySelf: 'center' }}
          onClick={() => void handleDiscard()}
        >
          Discard workout
        </button>
      </div>

      {/* Fixed bottom CTA: Next exercise or Finish workout */}
      <div className="v5-fixed-cta-bar v5-fixed-cta-bar--training">
        <div className="v5-fixed-cta-inner">
          {!isLastEx ? (
            <button
              type="button"
              className="v5-primary-btn v5-primary-btn--training"
              onClick={() => setActiveIdx((i) => Math.min(session.exercises.length - 1, i + 1))}
            >
              Next exercise
              <IconArrowRight />
            </button>
          ) : (
            <button
              type="button"
              className="v5-primary-btn v5-primary-btn--training"
              disabled={finishing || totalCompleted === 0}
              onClick={() => void handleFinish()}
            >
              {finishing ? 'Saving…' : 'Finish workout'}
            </button>
          )}
        </div>
      </div>
    </main>
  )
}
