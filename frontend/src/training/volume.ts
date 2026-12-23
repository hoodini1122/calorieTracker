import type {
  EquipmentType,
  LoadMode,
  MuscleGroup,
  SessionExerciseDto,
  SessionSetDto,
} from '../api/trainingClient'
import barbellSquatImg from '../assets/training/exercises/barbell-squat.png'
import benchPressImg from '../assets/training/exercises/bench-press.png'
import bicepsCurlImg from '../assets/training/exercises/biceps-curl.png'
import dumbbellRowImg from '../assets/training/exercises/dumbbell-row.png'
import inclineDumbbellPressImg from '../assets/training/exercises/incline-dumbbell-press.png'
import lateralRaiseImg from '../assets/training/exercises/lateral-raise.png'
import pushUpImg from '../assets/training/exercises/push-up.png'
import shoulderPressImg from '../assets/training/exercises/shoulder-press.png'
import tricepsPushdownImg from '../assets/training/exercises/triceps-pushdown.png'

export const EXERCISE_ARTWORK: Record<string, string> = {
  'barbell-squat': barbellSquatImg,
  'bench-press': benchPressImg,
  'biceps-curl': bicepsCurlImg,
  'dumbbell-row': dumbbellRowImg,
  'incline-dumbbell-press': inclineDumbbellPressImg,
  'lateral-raise': lateralRaiseImg,
  'push-up': pushUpImg,
  'shoulder-press': shoulderPressImg,
  'triceps-pushdown': tricepsPushdownImg,
}

export const MUSCLE_GROUP_META: Record<MuscleGroup, { label: string; mapKeys: string[] }> = {
  CHEST: { label: 'Chest', mapKeys: ['chest'] },
  BACK: { label: 'Back', mapKeys: ['upper', 'lower', 'lats', 'traps'] },
  SHOULDERS: { label: 'Shoulders', mapKeys: ['shoulder'] },
  BICEPS: { label: 'Biceps', mapKeys: ['bicep'] },
  TRICEPS: { label: 'Triceps', mapKeys: ['tricep'] },
  CORE: { label: 'Core', mapKeys: ['abs', 'oblique'] },
  QUADS: { label: 'Quads', mapKeys: ['quad'] },
  GLUTES: { label: 'Glutes', mapKeys: ['glute'] },
  HAMSTRINGS: { label: 'Hamstrings', mapKeys: ['ham'] },
  CALVES: { label: 'Calves', mapKeys: ['calves'] },
  FOREARMS: { label: 'Forearms', mapKeys: ['arm'] },
  ADDUCTORS: { label: 'Inner thighs', mapKeys: ['inner'] },
}

/** Exact filter chip order per docs/design/training-service-contract.md §2 */
export const FILTER_CHIP_GROUPS: MuscleGroup[] = [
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

export const EQUIPMENT_OPTIONS: Array<{ value: EquipmentType; label: string }> = [
  { value: 'BARBELL', label: 'Barbell' },
  { value: 'DUMBBELLS', label: 'Dumbbells' },
  { value: 'CABLE', label: 'Cable' },
  { value: 'MACHINE', label: 'Machine' },
  { value: 'BODYWEIGHT', label: 'Bodyweight' },
  { value: 'KETTLEBELL', label: 'Kettlebell' },
  { value: 'BAND', label: 'Band' },
]

export const WEEKDAY_LABELS = [
  { day: 1, short: 'Mon', full: 'Monday' },
  { day: 2, short: 'Tue', full: 'Tuesday' },
  { day: 3, short: 'Wed', full: 'Wednesday' },
  { day: 4, short: 'Thu', full: 'Thursday' },
  { day: 5, short: 'Fri', full: 'Friday' },
  { day: 6, short: 'Sat', full: 'Saturday' },
  { day: 7, short: 'Sun', full: 'Sunday' },
]

export function weekdayLabel(dayOfWeek: number): string {
  return WEEKDAY_LABELS.find((d) => d.day === dayOfWeek)?.short ?? `D${dayOfWeek}`
}

/**
 * Exact volume rule per training-service-contract.md §2:
 * - TOTAL: kg × reps
 * - PER_HAND: 2 × kg × reps (both dumbbells)
 * - BODYWEIGHT: added kg × reps (0 if none)
 */
export function setVolumeKg(
  kg: number | null | undefined,
  reps: number | null | undefined,
  loadMode: LoadMode,
): number {
  if (reps == null || !Number.isFinite(reps) || reps <= 0) return 0
  const weight = kg != null && Number.isFinite(kg) && kg >= 0 ? kg : 0
  const multiplier = loadMode === 'PER_HAND' ? 2 : 1
  return Math.round(multiplier * weight * reps * 100) / 100
}

export function isSetCompleted(set: SessionSetDto): boolean {
  return Boolean(set.completedAt)
}

export function exerciseSubtotalKg(exercise: SessionExerciseDto): number {
  return exercise.sets.reduce((sum, s) => {
    if (!isSetCompleted(s)) return sum
    return sum + setVolumeKg(s.kg, s.reps, exercise.loadMode)
  }, 0)
}

export function sessionVolumeKg(exercises: SessionExerciseDto[]): number {
  return exercises.reduce((sum, ex) => sum + exerciseSubtotalKg(ex), 0)
}

export function completedSetsCount(exercises: SessionExerciseDto[]): number {
  return exercises.reduce(
    (sum, ex) => sum + ex.sets.filter((s) => isSetCompleted(s)).length,
    0,
  )
}

export function estimatedWorkoutMinutes(
  exercises: Array<{ sets: number; restSec: number }>,
): number {
  if (exercises.length === 0) return 0
  const totalSec = exercises.reduce(
    (sum, ex) => sum + (ex.sets * (45 + ex.restSec) + 180),
    0,
  )
  return Math.round(totalSec / 300) * 5
}

export function mondayOfWeek(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  const day = dt.getUTCDay() // 0 Sun .. 6 Sat
  const diff = day === 0 ? -6 : 1 - day
  dt.setUTCDate(dt.getUTCDate() + diff)
  return dt.toISOString().slice(0, 10)
}

export function coverageBand(sets: number): 0 | 1 | 2 | 3 {
  if (sets <= 0) return 0
  if (sets <= 5) return 1
  if (sets <= 8) return 2
  return 3
}

export function formatKg(value: number): string {
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(value)
}

export function generateUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0
    const v = c === 'x' ? r : (r & 0x3) | 0x8
    return v.toString(16)
  })
}
