import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { fetchExercises, type EquipmentType, type MuscleGroup } from '../../api/trainingClient'
import { MuscleMap } from '../../components/training/MuscleMap'
import { formatEquipmentLabel } from '../../training/planDraftStore'
import {
  EQUIPMENT_OPTIONS,
  EXERCISE_ARTWORK,
  MUSCLE_GROUP_META,
} from '../../training/volume'
import {
  IconArrowLeft,
  IconCheck,
  IconChevronDown,
  IconPlus,
  IconSearch,
  IconSliders,
} from '../../ui/v5/v5Icons'

const MUSCLE_SHEET_GROUPS: MuscleGroup[] = [
  'CHEST',
  'BACK',
  'SHOULDERS',
  'BICEPS',
  'TRICEPS',
  'CORE',
  'QUADS',
  'GLUTES',
  'HAMSTRINGS',
  'CALVES',
]

export default function ExerciseLibraryPage() {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const muscleMode = searchParams.get('filter') === 'muscle'
  const initialMuscle = (searchParams.get('muscle') as MuscleGroup | null) ?? (muscleMode ? 'CHEST' : null)

  const [group, setGroup] = useState<MuscleGroup | null>(initialMuscle)
  const [equipment, setEquipment] = useState<EquipmentType | null>(null)
  const [search, setSearch] = useState('')
  const [selectedIds, setSelectedIds] = useState<Set<string>>(
    () => new Set(
      (searchParams.get('selected') || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  )

  const exercisesQuery = useQuery({
    queryKey: ['training', 'exercises'],
    queryFn: () => fetchExercises(),
  })

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return (exercisesQuery.data ?? []).filter((ex) => {
      if (group && ex.primary.group !== group) return false
      if (equipment && ex.equipment !== equipment) return false
      if (q && !ex.name.toLowerCase().includes(q)) return false
      return true
    })
  }, [exercisesQuery.data, group, equipment, search])

  function toggleSelected(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function openMuscleSheet() {
    const next = new URLSearchParams(searchParams)
    next.set('filter', 'muscle')
    if (group) next.set('muscle', group)
    else next.set('muscle', 'CHEST')
    setSearchParams(next)
  }

  function closeMuscleSheet() {
    const next = new URLSearchParams(searchParams)
    next.delete('filter')
    if (group) next.set('muscle', group)
    setSearchParams(next)
  }

  const activeMuscleKeys = group ? (MUSCLE_GROUP_META[group]?.mapKeys ?? []) : []

  if (muscleMode) {
    /* ============================
       s16 MUSCLE GROUP FILTER VIEW
       ============================ */
    return (
      <main className="v5-domain-training v5-page--with-cta">
        <header className="v5-tr-detail-header">
          <button type="button" className="v5-circle-btn" aria-label="Back to exercises" onClick={closeMuscleSheet}>
            <IconArrowLeft />
          </button>
          <h1 className="v5-tr-detail-title">Muscle group</h1>
          <button
            type="button"
            className="v5-tr-text-btn"
            onClick={() => setGroup(null)}
          >
            Clear
          </button>
        </header>

        <section className="v5-tr-card v5-tr-card--padded" style={{ marginTop: 6 }}>
          <div className="v5-muscle-map-pair--large">
            <MuscleMap
              primaryKeys={activeMuscleKeys}
              secondaryKeys={[]}
              ariaLabel={group ? `Highlighted muscle: ${MUSCLE_GROUP_META[group].label}` : 'All muscles'}
            />
          </div>
          <div className="v5-chip-row v5-chip-row--center" role="group" aria-label="Muscle filter" style={{ marginTop: 12 }}>
            {MUSCLE_SHEET_GROUPS.map((g) => {
              const active = group === g
              return (
                <button
                  key={g}
                  type="button"
                  aria-pressed={active}
                  className={`v5-filter-chip ${active ? 'is-selected' : ''}`.trim()}
                  onClick={() => setGroup(active ? null : g)}
                >
                  {active && <IconCheck />}
                  {MUSCLE_GROUP_META[g].label}
                </button>
              )
            })}
          </div>
        </section>

        <div className="v5-tr-section-head">
          <h2>{group ? `${MUSCLE_GROUP_META[group].label} exercises` : 'Exercises'}</h2>
          <span className="v5-tr-row-sub">
            {filtered.length} {filtered.length === 1 ? 'result' : 'results'}
          </span>
        </div>

        <div className="v5-tr-card">
          {filtered.map((ex) => {
            const thumb = EXERCISE_ARTWORK[ex.id] ?? null
            const isSelected = selectedIds.has(ex.id)
            return (
              <div key={ex.id} className="v5-tr-ex-row">
                <span className="v5-exercise-thumb">
                  {thumb ? <img src={thumb} alt="" /> : <strong>{ex.name.slice(0, 1)}</strong>}
                </span>
                <Link
                  to={`/training/exercises/${ex.id}`}
                  className="v5-tr-row-copy"
                  style={{ textDecoration: 'none' }}
                >
                  <span className="v5-tr-row-title">{ex.name}</span>
                  <span className="v5-tr-row-sub">{formatEquipmentLabel(ex.equipment)}</span>
                </Link>
                <button
                  type="button"
                  className={`v5-tr-pick-btn ${isSelected ? 'is-selected' : ''}`.trim()}
                  aria-pressed={isSelected}
                  aria-label={`${isSelected ? 'Remove' : 'Select'} ${ex.name}`}
                  onClick={() => toggleSelected(ex.id)}
                >
                  {isSelected ? <IconCheck /> : <IconPlus />}
                </button>
              </div>
            )
          })}
        </div>

        <div className="v5-fixed-cta-bar v5-fixed-cta-bar--training">
          <div className="v5-fixed-cta-inner">
            <button
              type="button"
              className="v5-primary-btn v5-primary-btn--training"
              onClick={closeMuscleSheet}
            >
              Apply filter
            </button>
          </div>
        </div>
      </main>
    )
  }

  /* ============================
     s6 ADD EXERCISES
     ============================ */
  return (
    <main className="v5-domain-training v5-page--with-cta">
      <header className="v5-tr-detail-header">
        <Link to="/training" className="v5-circle-btn" aria-label="Back to training">
          <IconArrowLeft />
        </Link>
        <h1 className="v5-tr-detail-title">Add exercises</h1>
        <span style={{ width: 40 }} aria-hidden="true" />
      </header>

      <div className="v5-tr-search-box">
        <IconSearch />
        <input
          type="search"
          placeholder="Search exercises"
          aria-label="Search exercises"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 4 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button
            type="button"
            className={`v5-filter-chip ${group ? 'is-selected' : ''}`.trim()}
            onClick={openMuscleSheet}
          >
            {group ? MUSCLE_GROUP_META[group].label : 'Muscle group'}
            <IconChevronDown />
          </button>
          <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}>
            <select
              aria-label="Equipment filter"
              className={`v5-filter-chip ${equipment ? 'is-selected' : ''}`.trim()}
              style={{ appearance: 'none', paddingRight: 30 }}
              value={equipment ?? ''}
              onChange={(e) => setEquipment((e.target.value || null) as EquipmentType | null)}
            >
              <option value="">Equipment</option>
              {EQUIPMENT_OPTIONS.map((eq) => (
                <option key={eq.value} value={eq.value}>{eq.label}</option>
              ))}
            </select>
            <span style={{ position: 'absolute', right: 10, pointerEvents: 'none', display: 'inline-flex', width: 14, height: 14 }}>
              <IconChevronDown />
            </span>
          </div>
        </div>
        <button type="button" className="v5-tr-circle-btn" aria-label="Filter options" onClick={openMuscleSheet}>
          <IconSliders />
        </button>
      </div>

      <div className="v5-tr-section-head">
        <h2>Exercises</h2>
        <span className="v5-tr-row-sub" data-testid="selected-exercise-count">
          {selectedIds.size} selected
        </span>
      </div>

      {exercisesQuery.isLoading && <p className="v5-tr-row-sub">Loading exercises…</p>}
      {exercisesQuery.isError && (
        <div role="alert" className="v5-tr-card v5-tr-card--padded">
          <p className="error">Could not load exercises.</p>
          <button type="button" className="btn btn-secondary btn-compact" onClick={() => void exercisesQuery.refetch()}>
            Try again
          </button>
        </div>
      )}

      <div className="v5-tr-card">
        {filtered.map((ex) => {
          const thumb = EXERCISE_ARTWORK[ex.id] ?? null
          const isSelected = selectedIds.has(ex.id)
          return (
            <div key={ex.id} className="v5-tr-ex-row">
              <span className="v5-exercise-thumb">
                {thumb ? <img src={thumb} alt="" /> : <strong>{ex.name.slice(0, 1)}</strong>}
              </span>
              <Link
                to={`/training/exercises/${ex.id}`}
                className="v5-tr-row-copy"
                style={{ textDecoration: 'none' }}
              >
                <span className="v5-tr-row-title">{ex.name}</span>
                <span className="v5-tr-row-sub">
                  {ex.primary.label} · {formatEquipmentLabel(ex.equipment)}
                </span>
              </Link>
              <button
                type="button"
                className={`v5-tr-pick-btn ${isSelected ? 'is-selected' : ''}`.trim()}
                aria-pressed={isSelected}
                aria-label={`${isSelected ? 'Remove' : 'Select'} ${ex.name}`}
                onClick={() => toggleSelected(ex.id)}
              >
                {isSelected ? <IconCheck /> : <IconPlus />}
              </button>
            </div>
          )
        })}
      </div>

      <div className="v5-fixed-cta-bar v5-fixed-cta-bar--training">
        <div className="v5-fixed-cta-inner">
          <button
            type="button"
            className="v5-primary-btn v5-primary-btn--training"
            onClick={() => {
              if (selectedIds.size > 0) {
                navigate('/training/plans/new', {
                  state: { preselectedExerciseIds: [...selectedIds] },
                })
              } else {
                navigate(-1)
              }
            }}
          >
            Done
            <IconCheck />
          </button>
        </div>
      </div>
    </main>
  )
}
