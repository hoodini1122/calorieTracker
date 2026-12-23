import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import {
  createPlan,
  fetchExercises,
  fetchPlanById,
  updatePlan,
  type EquipmentType,
  type MuscleGroup,
  type SavePlanInput,
} from '../../api/trainingClient'
import { formatLocalDate } from '../../diary/formatDay'
import { buildOriginState } from '../../navigation/origin'
import {
  clearPlanDraft,
  formatEquipmentLabel,
  getPlanDraft,
  setPlanDraft,
  type EditablePlanExercise,
  type EditablePlanWorkout,
} from '../../training/planDraftStore'
import {
  EQUIPMENT_OPTIONS,
  estimatedWorkoutMinutes,
  FILTER_CHIP_GROUPS,
  generateUuid,
  MUSCLE_GROUP_META,
  WEEKDAY_LABELS,
} from '../../training/volume'
import {
  IconCalendar,
  IconCheck,
  IconChevronDown,
  IconChevronRight,
  IconPencil,
  IconTimer,
  IconX,
} from '../../ui/v5/v5Icons'

function hashDraftContent(
  name: string,
  startDate: string,
  durationWeeks: number,
  workouts: EditablePlanWorkout[],
): string {
  return JSON.stringify({ name: name.trim(), startDate, durationWeeks, workouts })
}

function formatStartDisplay(iso: string): string {
  const dt = new Date(`${iso}T12:00:00Z`)
  if (!Number.isFinite(dt.getTime())) return iso
  const wd = dt.toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' })
  const day = dt.toLocaleDateString('en-GB', { day: 'numeric', timeZone: 'UTC' })
  const mon = dt.toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' })
  return `${wd}, ${day} ${mon}`
}

export default function PlanEditorPage() {
  const { id } = useParams()
  const location = useLocation()
  const isNew = !id || id === 'new'
  const draftKey = isNew ? 'new' : id!
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const preselected = ((location.state ?? null) as { preselectedExerciseIds?: string[] } | null)
    ?.preselectedExerciseIds
  const existingDraft = getPlanDraft(draftKey)

  const planQuery = useQuery({
    queryKey: ['training', 'plan', id],
    queryFn: () => fetchPlanById(id!),
    enabled: !isNew && !existingDraft,
  })
  const exercisesQuery = useQuery({
    queryKey: ['training', 'exercises'],
    queryFn: () => fetchExercises(),
  })

  const [planId, setPlanId] = useState(() => existingDraft?.planId ?? (isNew ? generateUuid() : id!))
  const [name, setName] = useState(() => existingDraft?.name ?? '')
  const [startDate, setStartDate] = useState(() => existingDraft?.startDate ?? formatLocalDate())
  const [durationWeeks, setDurationWeeks] = useState(() => existingDraft?.durationWeeks ?? 6)
  const [version, setVersion] = useState<number | undefined>(() => existingDraft?.version)
  const [workouts, setWorkouts] = useState<EditablePlanWorkout[]>(() =>
    existingDraft?.workouts ?? [{ id: generateUuid(), dayOfWeek: 1, name: 'Day 1', exercises: [] }],
  )
  const [selectedWorkoutIdx, setSelectedWorkoutIdx] = useState(() => existingDraft?.selectedWorkoutIdx ?? 0)
  const saveIdRef = useRef<string>(existingDraft?.saveId ?? generateUuid())
  const lastContentHashRef = useRef<string>(existingDraft?.contentHash ?? '')

  const [pickerOpen, setPickerOpen] = useState(false)
  const [filterGroup, setFilterGroup] = useState<MuscleGroup | null>(null)
  const [filterEquip, setFilterEquip] = useState<EquipmentType | null>(null)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set(preselected ?? []))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const hydratedFromServerRef = useRef(Boolean(existingDraft))
  const dirtyRef = useRef(Boolean(existingDraft))
  const savedRef = useRef(false)
  const startDateInputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    if (planQuery.data && !hydratedFromServerRef.current) {
      hydratedFromServerRef.current = true
      const p = planQuery.data
      setPlanId(p.id)
      setName(p.name)
      setStartDate(p.startDate)
      setDurationWeeks(p.durationWeeks)
      setVersion(p.version)
      setWorkouts(
        p.workouts.map((w) => ({
          id: w.id,
          dayOfWeek: w.dayOfWeek,
          name: w.name,
          exercises: w.exercises.map((e) => ({ ...e })),
        })),
      )
      setSelectedWorkoutIdx(0)
    }
  }, [planQuery.data])

  useEffect(() => {
    if (preselected && preselected.length > 0) setPickerOpen(true)
  }, [])

  useEffect(() => {
    if (savedRef.current) return
    if (!isNew && !hydratedFromServerRef.current) return
    if (!dirtyRef.current) return
    const contentHash = hashDraftContent(name, startDate, durationWeeks, workouts)
    if (contentHash !== lastContentHashRef.current) {
      saveIdRef.current = generateUuid()
      lastContentHashRef.current = contentHash
    }
    setPlanDraft(draftKey, {
      planId,
      name,
      startDate,
      durationWeeks,
      version,
      workouts,
      selectedWorkoutIdx,
      saveId: saveIdRef.current,
      contentHash,
    })
  }, [isNew, draftKey, planId, name, startDate, durationWeeks, version, workouts, selectedWorkoutIdx])

  const catalogue = exercisesQuery.data ?? []
  const byId = useMemo(() => new Map(catalogue.map((e) => [e.id, e])), [catalogue])
  const filteredCatalogue = useMemo(() => {
    return catalogue.filter((ex) => {
      if (filterGroup && ex.primary.group !== filterGroup) return false
      if (filterEquip && ex.equipment !== filterEquip) return false
      return true
    })
  }, [catalogue, filterGroup, filterEquip])

  const totalPrimarySets = workouts.reduce(
    (sum, w) => sum + w.exercises.reduce((s, e) => s + e.sets, 0),
    0,
  )
  const activeWorkout = workouts[selectedWorkoutIdx] ?? workouts[0]

  function toggleDay(dayOfWeek: number) {
    dirtyRef.current = true
    setWorkouts((prev) => {
      const existingIdx = prev.findIndex((w) => w.dayOfWeek === dayOfWeek)
      if (existingIdx >= 0) {
        if (prev.length === 1) return prev
        const target = prev[existingIdx]
        if (
          target.exercises.length > 0 &&
          typeof window.confirm === 'function' &&
          !window.confirm(`Remove ${target.name} and its ${target.exercises.length} exercise(s)?`)
        ) {
          return prev
        }
        const next = prev.filter((w) => w.dayOfWeek !== dayOfWeek)
        setSelectedWorkoutIdx((idx) => Math.min(idx, next.length - 1))
        return next
      }
      const next = [
        ...prev,
        { id: generateUuid(), dayOfWeek, name: `Workout ${WEEKDAY_LABELS[dayOfWeek - 1].short}`, exercises: [] },
      ].sort((a, b) => a.dayOfWeek - b.dayOfWeek)
      setSelectedWorkoutIdx(next.findIndex((w) => w.dayOfWeek === dayOfWeek))
      return next
    })
  }

  function moveExercise(exIdx: number, delta: -1 | 1) {
    dirtyRef.current = true
    setWorkouts((prev) =>
      prev.map((w, i) => {
        if (i !== selectedWorkoutIdx) return w
        const target = exIdx + delta
        if (target < 0 || target >= w.exercises.length) return w
        const list = [...w.exercises]
        const [item] = list.splice(exIdx, 1)
        list.splice(target, 0, item)
        return { ...w, exercises: list }
      }),
    )
  }

  function removeExercise(exIdx: number) {
    dirtyRef.current = true
    setWorkouts((prev) =>
      prev.map((w, i) =>
        i !== selectedWorkoutIdx ? w : { ...w, exercises: w.exercises.filter((_, j) => j !== exIdx) },
      ),
    )
  }

  function togglePickerSelection(exId: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(exId)) next.delete(exId)
      else next.add(exId)
      return next
    })
  }

  function commitPickerSelection() {
    if (selectedIds.size === 0) {
      setPickerOpen(false)
      return
    }
    const added: EditablePlanExercise[] = []
    selectedIds.forEach((exId) => {
      const meta = byId.get(exId)
      added.push({
        id: generateUuid(),
        exerciseId: exId,
        sets: meta?.defaults.sets ?? 3,
        reps: meta?.defaults.reps ?? 10,
        restSec: meta?.defaults.restSec ?? 90,
        targetKg: null,
      })
    })
    dirtyRef.current = true
    setWorkouts((prev) =>
      prev.map((w, i) =>
        i !== selectedWorkoutIdx ? w : { ...w, exercises: [...w.exercises, ...added] },
      ),
    )
    setSelectedIds(new Set())
    setPickerOpen(false)
  }

  async function handleSave() {
    const trimmed = name.trim()
    if (!trimmed) {
      setError('Enter a plan name.')
      return
    }
    setSaving(true)
    setError(null)
    const payload: SavePlanInput = {
      id: planId,
      saveId: saveIdRef.current,
      version,
      name: trimmed,
      startDate,
      durationWeeks: Math.max(1, Math.min(52, Number(durationWeeks) || 6)),
      workouts: workouts.map((w) => ({
        id: w.id,
        dayOfWeek: w.dayOfWeek,
        name: w.name.trim() || `Day ${w.dayOfWeek}`,
        exercises: w.exercises,
      })),
    }
    try {
      if (isNew) {
        await createPlan(payload)
      } else {
        await updatePlan(planId, payload)
      }
      savedRef.current = true
      saveIdRef.current = generateUuid()
      clearPlanDraft(draftKey)
      await queryClient.invalidateQueries({ queryKey: ['training', 'plans'] })
      await queryClient.invalidateQueries({ queryKey: ['training', 'coverage'] })
      navigate('/training')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save plan')
    } finally {
      setSaving(false)
    }
  }

  return (
    <main className="v5-domain-training v5-page--with-cta">
      <div style={{ minHeight: 'calc(100vh - 96px)' }}>
        <header className="v5-tr-detail-header">
          <button
            type="button"
            className="v5-circle-btn"
            aria-label="Close plan editor"
            onClick={() => {
              clearPlanDraft(draftKey)
              navigate(-1)
            }}
          >
            <IconX />
          </button>
          <span style={{ width: 40 }} aria-hidden="true" />
        </header>

        <h1 className="v5-tr-large-title" style={{ marginBottom: 14 }}>
          {isNew ? 'New plan' : 'Edit plan'}
        </h1>

        {planQuery.isLoading && <p className="v5-tr-row-sub">Loading plan…</p>}
        {planQuery.isError && (
          <div role="alert" style={{ marginBottom: '12px' }}>
            <p className="error">Could not load workout plan.</p>
            <button type="button" className="btn btn-secondary btn-compact" onClick={() => void planQuery.refetch()}>
              Try again
            </button>
          </div>
        )}
        {error && <p className="error" role="alert">{error}</p>}

        {/* Plan metadata card */}
        <section className="v5-tr-card" style={{ padding: '12px 17px 6px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingBottom: 10 }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <label htmlFor="plan-name" className="v5-tr-row-sub" style={{ display: 'block', marginBottom: 2 }}>
                Plan name
              </label>
              <input
                id="plan-name"
                className="v5-tr-inline-input"
                placeholder="Strength split"
                value={name}
                onChange={(e) => {
                  dirtyRef.current = true
                  setName(e.target.value)
                }}
              />
            </div>
            <span style={{ color: 'var(--v5-secondary)', display: 'inline-flex', paddingLeft: 10 }}>
              <IconPencil />
            </span>
          </div>

          <div className="v5-tr-form-row">
            <span className="v5-tr-form-label">
              <IconCalendar />
              Starts
            </span>
            <button
              type="button"
              className="v5-tr-section-link"
              style={{ color: 'var(--v5-ink)', fontWeight: 650 }}
              onClick={() => startDateInputRef.current?.showPicker?.() ?? startDateInputRef.current?.focus()}
            >
              {formatStartDisplay(startDate)}
              <IconChevronRight />
            </button>
            <input
              ref={startDateInputRef}
              id="plan-start"
              type="date"
              className="sr-only"
              aria-label="Start date"
              value={startDate}
              onChange={(e) => {
                dirtyRef.current = true
                setStartDate(e.target.value)
              }}
            />
          </div>

          <div className="v5-tr-form-row">
            <span className="v5-tr-form-label">
              <IconTimer />
              Duration
            </span>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <select
                id="plan-weeks"
                aria-label="Duration (weeks)"
                value={durationWeeks}
                onChange={(e) => {
                  dirtyRef.current = true
                  setDurationWeeks(Number(e.target.value))
                }}
                style={{
                  appearance: 'none',
                  border: 0,
                  background: 'transparent',
                  color: 'var(--v5-ink)',
                  fontWeight: 650,
                  fontSize: 14,
                  textAlign: 'right',
                  cursor: 'pointer',
                }}
              >
                {[4, 6, 8, 10, 12, 16].map((wk) => (
                  <option key={wk} value={wk}>{wk} weeks</option>
                ))}
              </select>
              <IconChevronDown className="v5-tr-row-chevron" />
            </div>
          </div>
        </section>

        {/* Training days */}
        <div className="v5-tr-section-head">
          <h2>Training days</h2>
          <span className="v5-tr-row-sub">
            {workouts.length} {workouts.length === 1 ? 'day' : 'days'} a week
          </span>
        </div>

        <div className="v5-weekday-row" role="group" aria-label="Training days">
          {WEEKDAY_LABELS.map((wd) => {
            const active = workouts.some((w) => w.dayOfWeek === wd.day)
            return (
              <button
                key={wd.day}
                type="button"
                aria-pressed={active}
                aria-label={wd.short}
                className={`v5-weekday-circle ${active ? 'is-active' : ''}`.trim()}
                onClick={() => toggleDay(wd.day)}
              >
                {wd.short.slice(0, 1)}
              </button>
            )
          })}
        </div>

        {/* Weekly schedule */}
        <div className="v5-tr-section-head">
          <h2>Weekly schedule</h2>
        </div>

        <div className="v5-tr-card">
          {workouts.map((w, idx) => {
            const est = estimatedWorkoutMinutes(w.exercises) || (w.name.toLowerCase().includes('full') ? 55 : w.name.toLowerCase().includes('leg') ? 50 : 45)
            const isSelected = idx === selectedWorkoutIdx
            return (
              <Link
                key={w.id}
                to={!isNew ? `/training/plans/${encodeURIComponent(planId)}/workouts/${encodeURIComponent(w.id)}/edit` : '#'}
                onClick={(e) => {
                  setSelectedWorkoutIdx(idx)
                  if (isNew) {
                    e.preventDefault()
                  }
                }}
                className="v5-tr-plan-row"
              >
                <span className={`v5-tr-day-badge ${isSelected ? 'is-highlight' : ''}`.trim()}>
                  {WEEKDAY_LABELS[w.dayOfWeek - 1]?.short}
                </span>
                <span className="v5-tr-row-copy">
                  <span className="v5-tr-row-title">{w.name}</span>
                  <span className="v5-tr-row-sub">
                    {w.exercises.length} exercises · {est} min
                  </span>
                </span>
                <IconChevronRight className="v5-tr-row-chevron" />
              </Link>
            )
          })}
        </div>
      </div>

      {/* Below the fold: full exercise editor & test controls */}
      <section className="v5-tr-card v5-tr-card--padded" style={{ display: 'grid', gap: 10, marginTop: 20 }}>
        <p className="v5-tr-row-sub" data-testid="plan-total-sets" style={{ margin: 0 }}>
          Total primary sets / week: <strong>{totalPrimarySets}</strong>
        </p>

        {activeWorkout && activeWorkout.exercises.map((ex, idx) => {
          const meta = byId.get(ex.exerciseId)
          return (
            <div
              key={ex.id}
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 8,
                borderTop: '1px solid var(--v5-divider)',
                paddingTop: 8,
              }}
            >
              <Link
                to={`/training/exercises/${ex.exerciseId}`}
                state={buildOriginState(location.pathname)}
                style={{ fontWeight: 700, textDecoration: 'none' }}
              >
                {meta?.name ?? ex.exerciseId}
              </Link>
              <div style={{ display: 'flex', gap: 4 }}>
                <button type="button" className="v5-filter-chip" aria-label={`Move ${meta?.name ?? ex.exerciseId} up`} disabled={idx === 0} onClick={() => moveExercise(idx, -1)}>↑</button>
                <button type="button" className="v5-filter-chip" aria-label={`Move ${meta?.name ?? ex.exerciseId} down`} disabled={idx === activeWorkout.exercises.length - 1} onClick={() => moveExercise(idx, 1)}>↓</button>
                <button type="button" className="v5-filter-chip" aria-label={`Remove ${meta?.name ?? ex.exerciseId}`} onClick={() => removeExercise(idx)}>×</button>
              </div>
            </div>
          )
        })}

        <button type="button" className="v5-tr-outline-btn" onClick={() => setPickerOpen((o) => !o)}>
          {pickerOpen ? 'Hide exercise picker' : '+ Add exercises'}
        </button>

        {pickerOpen && (
          <div style={{ display: 'grid', gap: 8 }}>
            <div className="v5-chip-row" role="group" aria-label="Filter by muscle">
              <button type="button" className={`v5-filter-chip ${filterGroup === null ? 'is-selected' : ''}`} onClick={() => setFilterGroup(null)}>All</button>
              {FILTER_CHIP_GROUPS.map((g) => (
                <button
                  key={g}
                  type="button"
                  className={`v5-filter-chip ${filterGroup === g ? 'is-selected' : ''}`}
                  onClick={() => setFilterGroup(filterGroup === g ? null : g)}
                >
                  {MUSCLE_GROUP_META[g].label}
                </button>
              ))}
            </div>
            <div className="v5-chip-row" role="group" aria-label="Filter by equipment">
              {EQUIPMENT_OPTIONS.map((eq) => (
                <button
                  key={eq.value}
                  type="button"
                  className={`v5-filter-chip ${filterEquip === eq.value ? 'is-selected' : ''}`}
                  onClick={() => setFilterEquip(filterEquip === eq.value ? null : eq.value)}
                >
                  {eq.label}
                </button>
              ))}
            </div>
            {filteredCatalogue.map((ex) => {
              const chosen = selectedIds.has(ex.id)
              return (
                <button
                  key={ex.id}
                  type="button"
                  aria-pressed={chosen}
                  className="v5-tr-ex-row"
                  style={{ border: chosen ? '1.5px solid var(--v5-training-action)' : '1px solid var(--v5-divider)', borderRadius: 12, padding: '8px 12px', background: 'transparent', cursor: 'pointer', width: '100%', textAlign: 'left' }}
                  onClick={() => togglePickerSelection(ex.id)}
                >
                  <span className="v5-tr-row-copy">
                    <span className="v5-tr-row-title">{ex.name}</span>
                    <span className="v5-tr-row-sub">
                      {ex.primary.label} · {formatEquipmentLabel(ex.equipment)}
                    </span>
                  </span>
                  {chosen && <IconCheck />}
                </button>
              )
            })}
            <button
              type="button"
              className="v5-primary-btn v5-primary-btn--training"
              onClick={commitPickerSelection}
              data-testid="add-selected-exercises-btn"
            >
              Add selected ({selectedIds.size})
            </button>
          </div>
        )}
      </section>

      <div className="v5-fixed-cta-bar v5-fixed-cta-bar--training">
        <div className="v5-fixed-cta-inner">
          <button
            type="button"
            className="v5-primary-btn v5-primary-btn--training"
            disabled={saving}
            onClick={() => void handleSave()}
          >
            {saving ? 'Saving…' : 'Save plan'}
          </button>
        </div>
      </div>
    </main>
  )
}
