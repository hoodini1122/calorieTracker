export interface EditablePlanExercise {
  id: string
  exerciseId: string
  sets: number
  reps: number
  restSec: number
  targetKg: number | null
}

export interface EditablePlanWorkout {
  id: string
  dayOfWeek: number
  name: string
  exercises: EditablePlanExercise[]
}

export interface PlanDraft {
  planId: string
  name: string
  startDate: string
  durationWeeks: number
  version?: number
  workouts: EditablePlanWorkout[]
  selectedWorkoutIdx: number
  saveId: string
  contentHash: string
}

const drafts = new Map<string, PlanDraft>()
const STORAGE_PREFIX = 'nutritrack.planDraft.'

export function getPlanDraft(key: string): PlanDraft | null {
  const mem = drafts.get(key)
  if (mem) return mem
  try {
    const raw = window.sessionStorage.getItem(`${STORAGE_PREFIX}${key}`)
    if (!raw) return null
    const parsed = JSON.parse(raw) as PlanDraft
    drafts.set(key, parsed)
    return parsed
  } catch {
    return null
  }
}

export function setPlanDraft(key: string, draft: PlanDraft): void {
  drafts.set(key, draft)
  try {
    window.sessionStorage.setItem(`${STORAGE_PREFIX}${key}`, JSON.stringify(draft))
  } catch {
    // ignore storage errors
  }
}

export function clearPlanDraft(key: string): void {
  drafts.delete(key)
  try {
    window.sessionStorage.removeItem(`${STORAGE_PREFIX}${key}`)
  } catch {
    // ignore storage errors
  }
}

export function clearAllPlanDrafts(): void {
  drafts.clear()
  try {
    const toRemove: string[] = []
    for (let i = 0; i < window.sessionStorage.length; i++) {
      const k = window.sessionStorage.key(i)
      if (k?.startsWith(STORAGE_PREFIX)) toRemove.push(k)
    }
    toRemove.forEach((k) => window.sessionStorage.removeItem(k))
  } catch {
    // ignore storage errors
  }
}

export function formatEquipmentLabel(equipment: string): string {
  switch (equipment) {
    case 'BARBELL':
      return 'Barbell'
    case 'DUMBBELLS':
      return 'Dumbbells'
    case 'CABLE':
      return 'Cable'
    case 'MACHINE':
      return 'Machine'
    case 'BODYWEIGHT':
      return 'Bodyweight'
    case 'KETTLEBELL':
      return 'Kettlebell'
    case 'BAND':
      return 'Band'
    default:
      return equipment
  }
}
