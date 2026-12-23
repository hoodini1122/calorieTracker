import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from 'react-router-dom'
import {
  activatePlan,
  discardSession,
  fetchActiveSession,
  fetchPlans,
  fetchTrainingWeeks,
  startSession,
  TrainingApiError,
  type PlanWorkoutDto,
} from '../../api/trainingClient'
import trainingHeroImg from '../../assets/training/training-hero.png'
import { formatLocalDate, shiftLocalDate } from '../../diary/formatDay'
import { useWorkout } from '../../training/workoutStore'
import { generateUuid, mondayOfWeek, weekdayLabel } from '../../training/volume'
import { ThemeToggleButton } from '../../theme/theme'
import { ListGroup, ListRow } from '../../ui/v5'
import {
  IconArrowRight,
  IconChevronRight,
  IconDumbbell,
  IconHistory,
  IconLayers,
  IconPlus,
  IconTimer,
  IconWeight,
} from '../../ui/v5/v5Icons'

const DAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

export default function TrainingHomePage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const today = formatLocalDate()
  const weekStart = mondayOfWeek(today)
  const { session: activeLocal, loadSession, clearLocal } = useWorkout()
  const [startError, setStartError] = useState<string | null>(null)
  const [conflictSessionId, setConflictSessionId] = useState<string | null>(null)

  const plansQuery = useQuery({
    queryKey: ['training', 'plans'],
    queryFn: fetchPlans,
  })
  const weeksQuery = useQuery({
    queryKey: ['training', 'weeks', today],
    queryFn: () => fetchTrainingWeeks(today, 1),
  })

  const activateMut = useMutation({
    mutationFn: (id: string) => activatePlan(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['training', 'plans'] }),
  })

  const plans = plansQuery.data ?? []
  const activePlan = plans.find((p) => p.active) ?? plans[0] ?? null
  const currentWeek = weeksQuery.data?.[weeksQuery.data.length - 1] ?? null

  const todayDow = (() => {
    const d = new Date(`${today}T12:00:00Z`).getUTCDay()
    return d === 0 ? 7 : d
  })()
  const nextWorkout: PlanWorkoutDto | null =
    activePlan?.workouts.find((w) => w.dayOfWeek === todayDow && w.exercises.length > 0) ??
    activePlan?.workouts.find((w) => w.exercises.length > 0) ??
    null

  const completedSet = new Set(currentWeek?.completedDates ?? [])
  const plannedDows = new Set((activePlan?.workouts ?? []).map((w) => w.dayOfWeek))
  const weekDays = DAY_LABELS.map((wd, i) => {
    const iso = shiftLocalDate(weekStart, i)
    const dow = i + 1
    return {
      iso,
      wd,
      dayNum: Number(iso.slice(8, 10)),
      isToday: iso === today,
      isDone: completedSet.has(iso) && iso < today,
      isPlanned: plannedDows.has(dow),
    }
  })

  function planWeekLabel(startDate: string, durationWeeks: number, isActive: boolean): string {
    if (!isActive) return `${durationWeeks} weeks`
    const elapsedDays = Math.max(
      0,
      Math.floor((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${startDate}T12:00:00Z`)) / 86400000),
    )
    const currentWk = Math.min(durationWeeks, Math.floor(elapsedDays / 7) + 1)
    return `Week ${currentWk} of ${durationWeeks}`
  }

  async function handleStartWorkout(workout: PlanWorkoutDto | null, name?: string) {
    setStartError(null)
    setConflictSessionId(null)
    if (activeLocal) {
      navigate('/training/session')
      return
    }
    try {
      const created = await startSession({
        id: generateUuid(),
        planWorkoutId: workout?.id ?? null,
        name: workout ? null : name ?? 'Quick workout',
        startedAt: new Date().toISOString(),
        localDate: today,
      })
      loadSession(created)
      navigate('/training/session')
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not start workout'
      const isActiveConflict =
        err instanceof TrainingApiError && err.code === 'ACTIVE_SESSION_EXISTS'
      if (isActiveConflict) {
        if (err.activeSessionId) {
          setConflictSessionId(err.activeSessionId)
          setStartError('Another workout is already in progress.')
          return
        }
        try {
          const active = await fetchActiveSession()
          setConflictSessionId(active.session?.id ?? 'existing')
          setStartError('Another workout is already in progress.')
          return
        } catch {
          setConflictSessionId('existing')
          setStartError('Another workout is already in progress.')
          return
        }
      }
      setStartError(msg)
    }
  }

  async function handleResumeConflict() {
    try {
      const active = await fetchActiveSession()
      if (active.session) {
        loadSession(active.session)
        setConflictSessionId(null)
        setStartError(null)
        navigate('/training/session')
      }
    } catch (err) {
      setStartError(err instanceof Error ? err.message : 'Could not resume workout')
    }
  }

  async function handleDiscardConflict() {
    if (!conflictSessionId || conflictSessionId === 'existing') return
    try {
      await discardSession(conflictSessionId)
      clearLocal()
      queryClient.setQueryData(['training', 'session', 'active'], { session: null })
      setConflictSessionId(null)
      setStartError(null)
    } catch (err) {
      setStartError(err instanceof Error ? err.message : 'Could not discard workout')
    }
  }

  const heroTarget =
    activeLocal
      ? '/training/session'
      : activePlan && nextWorkout
        ? `/training/plans/${encodeURIComponent(activePlan.id)}/workouts/${encodeURIComponent(nextWorkout.id)}`
        : null

  const weekMinutes = currentWeek ? Math.round(currentWeek.durationSec / 60) : 0
  const weekVolume = currentWeek ? Math.round(currentWeek.volumeKg) : 0

  return (
    <main className="v5-domain-training v5-page--with-nav">
      <div className="v5-tr-fold">
        <header className="v5-tr-root-header">
          <h1 className="v5-root-title">Training</h1>
          <div className="v5-tr-root-actions">
            <ThemeToggleButton />
            <Link to="/training/history" className="v5-tr-circle-btn" aria-label="Workout history">
              <IconHistory />
            </Link>
            <Link
              to="/training/plans/new"
              className="v5-tr-circle-btn v5-tr-circle-btn--solid"
              aria-label="New plan"
            >
              <IconPlus />
            </Link>
          </div>
        </header>

        {/* Week strip */}
        <div className="v5-tr-week-strip" role="group" aria-label="This week">
          {weekDays.map((d) => (
            <div key={d.iso} className={`v5-tr-day ${d.isToday ? 'is-today' : ''}`.trim()}>
              <span className="v5-tr-day-wd">{d.wd}</span>
              <span className="v5-tr-day-num">{d.dayNum}</span>
              <span
                className={`v5-tr-day-dot ${d.isDone ? 'v5-tr-day-dot--done' : d.isPlanned ? 'v5-tr-day-dot--planned' : ''}`.trim()}
                aria-hidden="true"
              />
            </div>
          ))}
        </div>

        {/* Hero banner */}
        <section
          className="v5-training-hero"
          style={{ backgroundImage: `url(${trainingHeroImg})` }}
          aria-label="Workout hero"
        >
          <div className="v5-training-hero-body">
            <p className="v5-training-hero-kicker">
              {activeLocal ? 'In progress' : "Today's workout"}
            </p>
            <h2 className="v5-training-hero-title">
              {activeLocal
                ? activeLocal.name
                : nextWorkout
                  ? nextWorkout.name
                  : 'Start a workout'}
            </h2>
            <span className="v5-training-hero-meta">
              {activeLocal
                ? `${activeLocal.exercises.length} exercises`
                : nextWorkout
                  ? `${nextWorkout.exercises.length} exercises · ${nextWorkout.estimatedMin ?? 45} min`
                  : 'Create a plan or start an open session'}
            </span>
            {heroTarget ? (
              <Link to={heroTarget} className="v5-training-hero-cta">
                {activeLocal ? 'Resume workout' : 'View workout'}
                <IconArrowRight />
              </Link>
            ) : (
              <button
                type="button"
                className="v5-training-hero-cta"
                onClick={() => void handleStartWorkout(null)}
              >
                Quick workout
                <IconArrowRight />
              </button>
            )}
          </div>
        </section>

        {startError && (
          <div className="v5-tr-card v5-tr-card--padded" role="alert" style={{ marginTop: '12px' }}>
            <p className="error" style={{ marginTop: 0 }}>{startError}</p>
            {conflictSessionId && (
              <div style={{ display: 'flex', gap: '8px', marginTop: '8px' }}>
                <button type="button" className="btn btn-primary btn-compact" onClick={() => void handleResumeConflict()}>
                  Resume
                </button>
                <button type="button" className="btn btn-secondary btn-compact" onClick={() => void handleDiscardConflict()}>
                  Discard
                </button>
              </div>
            )}
          </div>
        )}

        {/* My plans */}
        <div className="v5-tr-section-head">
          <h2>My plans</h2>
          <Link to="/training/plans/new" className="v5-tr-section-link">
            New plan
            <IconPlus />
          </Link>
        </div>

        {plansQuery.isLoading && <p className="v5-tr-row-sub">Loading plans…</p>}
        {plansQuery.isError && (
          <div role="alert" className="v5-tr-card v5-tr-card--padded">
            <p className="error" style={{ marginTop: 0 }}>Could not load workout plans.</p>
            <button type="button" className="btn btn-secondary btn-compact" onClick={() => void plansQuery.refetch()}>
              Try again
            </button>
          </div>
        )}
        {!plansQuery.isLoading && !plansQuery.isError && plans.length === 0 && (
          <section className="v5-tr-card v5-tr-card--padded">
            <p className="v5-tr-row-sub" style={{ margin: 0 }}>
              No workout plans yet. Create your first plan to schedule your week.
            </p>
          </section>
        )}
        {!plansQuery.isError && plans.length > 0 && (
          <div className="v5-tr-card">
            {plans.map((plan, idx) => (
              <Link
                key={plan.id}
                to={`/training/coverage?weekStart=${weekStart}&planId=${encodeURIComponent(plan.id)}`}
                className="v5-tr-plan-row"
              >
                <span className={`v5-tr-plan-icon ${idx === 0 ? 'v5-tr-plan-icon--orange' : 'v5-tr-plan-icon--purple'}`}>
                  {idx === 0 ? <IconDumbbell /> : <IconLayers />}
                </span>
                <span className="v5-tr-row-copy">
                  <span className="v5-tr-row-title">{plan.name}</span>
                  <span className="v5-tr-row-sub">
                    {plan.summary.daysPerWeek} days a week · {planWeekLabel(plan.startDate, plan.durationWeeks, plan.active)}
                  </span>
                </span>
                <IconChevronRight className="v5-tr-row-chevron" />
              </Link>
            ))}
          </div>
        )}

        {/* This week */}
        <div className="v5-tr-section-head">
          <h2>This week</h2>
          <Link to="/training/history" className="v5-tr-section-link">
            History
            <IconChevronRight />
          </Link>
        </div>

        <section className="v5-tr-week-stats" aria-label="Weekly progress" data-testid="training-week-progress">
          <div className="v5-tr-week-stat">
            <span className="v5-tr-week-stat-label">
              <span style={{ color: 'var(--v5-training-action)', display: 'inline-flex' }}>
                <IconDumbbell />
              </span>
              Workouts
            </span>
            <span className="v5-tr-week-stat-val">
              {currentWeek ? currentWeek.completedPlannedWorkouts : 0}
              <small>/ {currentWeek ? currentWeek.plannedWorkouts : 0}</small>
            </span>
          </div>
          <div className="v5-tr-week-stat">
            <span className="v5-tr-week-stat-label">
              <span style={{ color: 'var(--v5-sleep-action)', display: 'inline-flex' }}>
                <IconTimer />
              </span>
              Time
            </span>
            <span className="v5-tr-week-stat-val">
              {weekMinutes}
              <small>min</small>
            </span>
          </div>
          <div className="v5-tr-week-stat">
            <span className="v5-tr-week-stat-label">
              <span style={{ color: 'var(--v5-stress-low)', display: 'inline-flex' }}>
                <IconWeight />
              </span>
              Volume
            </span>
            <span className="v5-tr-week-stat-val">
              {new Intl.NumberFormat('en-US').format(weekVolume)}
              <small>kg</small>
            </span>
          </div>
        </section>
      </div>

      {/* Below the fold: shortcuts, plan activation & full schedule */}
      <div style={{ display: 'grid', gap: '14px' }}>
        <ListGroup>
          <ListRow
            title="Weekly muscle coverage"
            subtitle="Planned vs completed sets by muscle group"
            to={`/training/coverage?weekStart=${weekStart}`}
            chevron
          />
          <ListRow
            title="Exercise library"
            subtitle="Filter by muscle & equipment with diagrams"
            to="/training/exercises"
            chevron
          />
          <ListRow
            title="Workout history"
            subtitle="Finished sessions and personal bests"
            to="/training/history"
            chevron
          />
          {!plansQuery.isError && plans.filter((p) => !p.active).map((plan) => (
            <ListRow
              key={`act-${plan.id}`}
              title={`Activate ${plan.name}`}
              subtitle={`${plan.summary.daysPerWeek} days/wk · ${plan.durationWeeks} weeks`}
              onClick={() => activateMut.mutate(plan.id)}
              trailing="Activate"
            />
          ))}
        </ListGroup>

        {activePlan && activePlan.workouts.length > 0 && (
          <>
            <div className="v5-tr-section-head">
              <h2>Schedule · {activePlan.name}</h2>
            </div>
            <ListGroup>
              {activePlan.workouts.map((w) => (
                <ListRow
                  key={w.id}
                  title={`${weekdayLabel(w.dayOfWeek)} · ${w.name}`}
                  subtitle={`${w.exercises.length} exercises · ${w.setCount ?? 0} sets · ~${w.estimatedMin ?? 0} min`}
                  onClick={() => void handleStartWorkout(w)}
                  trailing="Start"
                  chevron
                />
              ))}
            </ListGroup>
          </>
        )}
      </div>
    </main>
  )
}
