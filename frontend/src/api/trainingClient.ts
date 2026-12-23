import { authenticatedFetch } from './client'
import { formatHttpError, resolveApiBase } from './apiBase'

const apiBase = resolveApiBase(import.meta.env.VITE_API_BASE_URL)

export type MuscleGroup =
  | 'CHEST'
  | 'BACK'
  | 'SHOULDERS'
  | 'BICEPS'
  | 'TRICEPS'
  | 'CORE'
  | 'QUADS'
  | 'GLUTES'
  | 'HAMSTRINGS'
  | 'CALVES'
  | 'FOREARMS'
  | 'ADDUCTORS'

export type EquipmentType =
  | 'BARBELL'
  | 'DUMBBELLS'
  | 'CABLE'
  | 'MACHINE'
  | 'BODYWEIGHT'
  | 'KETTLEBELL'
  | 'BAND'

export type LoadMode = 'TOTAL' | 'PER_HAND' | 'BODYWEIGHT'

export interface MuscleTarget {
  group: MuscleGroup
  label: string
  mapKeys: string[]
}

export interface ExerciseDto {
  id: string
  name: string
  equipment: EquipmentType
  loadMode: LoadMode
  primary: MuscleTarget
  secondary: MuscleTarget[]
  defaults: {
    sets: number
    reps: number
    restSec: number
  }
}

export interface ExerciseHistoryResponse {
  exerciseId: string
  best: {
    kg: number
    reps: number
    date: string
    sessionId: string
  } | null
  changeKg: number | null
  sessions: Array<{
    sessionId: string
    date: string
    topSet: { kg: number; reps: number }
    completedSets: number
    volumeKg: number
    best: boolean
  }>
}

export interface PlanExerciseDto {
  id: string
  exerciseId: string
  sets: number
  reps: number
  restSec: number
  targetKg: number | null
}

export interface PlanWorkoutDto {
  id: string
  dayOfWeek: number // 1 = Monday .. 7 = Sunday
  name: string
  exercises: PlanExerciseDto[]
  estimatedMin?: number
  setCount?: number
}

export interface TrainingPlanDto {
  id: string
  name: string
  startDate: string
  durationWeeks: number
  active: boolean
  version: number
  workouts: PlanWorkoutDto[]
  summary: {
    daysPerWeek: number
    exerciseCount: number
    setCount: number
    endDate: string
    plannedSetsByGroup: Array<{ group: MuscleGroup; sets: number }>
  }
}

export interface SavePlanInput {
  id: string
  saveId: string
  version?: number
  name: string
  startDate: string
  durationWeeks: number
  workouts: Array<{
    id: string
    dayOfWeek: number
    name: string
    exercises: Array<{
      id: string
      exerciseId: string
      sets: number
      reps: number
      restSec: number
      targetKg: number | null
    }>
  }>
}

export interface SessionSetDto {
  id: string
  kg: number | null
  reps: number | null
  completedAt: string | null
}

export interface SessionExerciseDto {
  id: string
  exerciseId: string
  loadMode: LoadMode
  primaryGroup: MuscleGroup
  plannedSets: number
  plannedReps: number | null
  restSec: number
  sets: SessionSetDto[]
  previousSets?: Array<{ kg: number | null; reps: number | null }>
}

export interface SessionSummaryDto {
  durationSec: number
  completedSets: number
  plannedSets: number
  volumeKg: number
  setsByGroup: Array<{ group: MuscleGroup; completedSets: number }>
  personalBests: Array<{
    exerciseId: string
    kg: number
    reps: number
    previousKg: number | null
    previousReps: number | null
  }>
}

export interface WorkoutSessionDto {
  id: string
  status: 'IN_PROGRESS' | 'FINISHED' | 'DISCARDED'
  revision: number
  planId: string | null
  planWorkoutId: string | null
  planName: string | null
  name: string
  localDate: string
  startedAt: string
  finishedAt: string | null
  exercises: SessionExerciseDto[]
  summary: SessionSummaryDto | null
}

export interface SessionHistoryItem {
  id: string
  name: string
  planName: string | null
  planWorkoutId: string | null
  localDate: string
  startedAt: string
  durationSec: number
  completedSets: number
  volumeKg: number
  firstExerciseId: string | null
}

export interface TrainingWeekDto {
  weekStart: string
  weekEnd: string
  completedWorkouts: number
  completedPlannedWorkouts: number
  plannedWorkouts: number
  durationSec: number
  completedSets: number
  volumeKg: number
  completedDates: string[]
}

export interface CoverageResponse {
  weekStart: string
  planId: string | null
  plannedTotal: number
  completedTotal: number
  groups: Array<{
    group: MuscleGroup
    plannedSets: number
    completedSets: number
  }>
}

export class TrainingApiError extends Error {
  readonly status: number
  readonly code?: string
  readonly activeSessionId?: string

  constructor(message: string, status: number, code?: string, activeSessionId?: string) {
    super(message)
    this.name = 'TrainingApiError'
    this.status = status
    this.code = code
    this.activeSessionId = activeSessionId
  }
}

function toTrainingApiError(status: number, text: string): TrainingApiError {
  let code: string | undefined
  let activeSessionId: string | undefined
  try {
    const parsed = JSON.parse(text) as { code?: string; activeSessionId?: string }
    if (typeof parsed.code === 'string') code = parsed.code
    if (typeof parsed.activeSessionId === 'string') activeSessionId = parsed.activeSessionId
  } catch {
    // non-JSON error body
  }
  return new TrainingApiError(formatHttpError(status, text), status, code, activeSessionId)
}

async function parseJson<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const text = await response.text()
    throw toTrainingApiError(response.status, text)
  }
  return (await response.json()) as T
}

async function parseNoContent(response: Response): Promise<void> {
  if (!response.ok) {
    const text = await response.text()
    throw toTrainingApiError(response.status, text)
  }
}

export async function fetchExercises(filters?: {
  group?: MuscleGroup[]
  equipment?: EquipmentType[]
  q?: string
}): Promise<ExerciseDto[]> {
  const params = new URLSearchParams()
  filters?.group?.forEach((g) => params.append('group', g))
  filters?.equipment?.forEach((e) => params.append('equipment', e))
  if (filters?.q?.trim()) params.set('q', filters.q.trim())
  const qs = params.toString()
  const response = await authenticatedFetch(`${apiBase}/api/training/exercises${qs ? `?${qs}` : ''}`)
  return parseJson<ExerciseDto[]>(response)
}

export async function fetchExerciseById(id: string): Promise<ExerciseDto> {
  const response = await authenticatedFetch(`${apiBase}/api/training/exercises/${encodeURIComponent(id)}`)
  return parseJson<ExerciseDto>(response)
}

export async function fetchExerciseHistory(
  id: string,
  from: string,
  to: string,
): Promise<ExerciseHistoryResponse> {
  const params = new URLSearchParams({ from, to })
  const response = await authenticatedFetch(
    `${apiBase}/api/training/exercises/${encodeURIComponent(id)}/history?${params.toString()}`,
  )
  return parseJson<ExerciseHistoryResponse>(response)
}

export async function fetchPlans(): Promise<TrainingPlanDto[]> {
  const response = await authenticatedFetch(`${apiBase}/api/training/plans`)
  return parseJson<TrainingPlanDto[]>(response)
}

export async function fetchPlanById(id: string): Promise<TrainingPlanDto> {
  const response = await authenticatedFetch(`${apiBase}/api/training/plans/${encodeURIComponent(id)}`)
  return parseJson<TrainingPlanDto>(response)
}

export async function createPlan(input: SavePlanInput): Promise<TrainingPlanDto> {
  const response = await authenticatedFetch(`${apiBase}/api/training/plans`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  return parseJson<TrainingPlanDto>(response)
}

export async function updatePlan(id: string, input: SavePlanInput): Promise<TrainingPlanDto> {
  const response = await authenticatedFetch(`${apiBase}/api/training/plans/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  return parseJson<TrainingPlanDto>(response)
}

export async function activatePlan(id: string): Promise<TrainingPlanDto> {
  const response = await authenticatedFetch(
    `${apiBase}/api/training/plans/${encodeURIComponent(id)}/activate`,
    { method: 'POST' },
  )
  return parseJson<TrainingPlanDto>(response)
}

export async function deletePlan(id: string): Promise<void> {
  const response = await authenticatedFetch(`${apiBase}/api/training/plans/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
  return parseNoContent(response)
}

export async function startSession(input: {
  id: string
  planWorkoutId: string | null
  name?: string | null
  startedAt: string
  localDate: string
}): Promise<WorkoutSessionDto> {
  const response = await authenticatedFetch(`${apiBase}/api/training/sessions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  return parseJson<WorkoutSessionDto>(response)
}

export async function fetchActiveSession(): Promise<{ session: WorkoutSessionDto | null }> {
  const response = await authenticatedFetch(`${apiBase}/api/training/sessions/active`)
  return parseJson<{ session: WorkoutSessionDto | null }>(response)
}

export async function saveSession(
  id: string,
  input: { revision: number; exercises: SessionExerciseDto[] },
): Promise<WorkoutSessionDto> {
  const response = await authenticatedFetch(`${apiBase}/api/training/sessions/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  return parseJson<WorkoutSessionDto>(response)
}

export async function finishSession(
  id: string,
  input: { revision: number; finishedAt: string; exercises: SessionExerciseDto[] },
): Promise<WorkoutSessionDto> {
  const response = await authenticatedFetch(
    `${apiBase}/api/training/sessions/${encodeURIComponent(id)}/finish`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
  )
  return parseJson<WorkoutSessionDto>(response)
}

export async function fetchSessionById(id: string): Promise<WorkoutSessionDto> {
  const response = await authenticatedFetch(`${apiBase}/api/training/sessions/${encodeURIComponent(id)}`)
  return parseJson<WorkoutSessionDto>(response)
}

export async function fetchSessionHistory(input: {
  from: string
  to: string
  limit?: number
  before?: string | null
}): Promise<{ items: SessionHistoryItem[]; nextBefore: string | null }> {
  const params = new URLSearchParams({
    from: input.from,
    to: input.to,
    limit: String(input.limit ?? 20),
  })
  if (input.before) params.set('before', input.before)
  const response = await authenticatedFetch(`${apiBase}/api/training/sessions?${params.toString()}`)
  return parseJson<{ items: SessionHistoryItem[]; nextBefore: string | null }>(response)
}

export async function discardSession(id: string): Promise<void> {
  const response = await authenticatedFetch(`${apiBase}/api/training/sessions/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
  return parseNoContent(response)
}

export async function fetchTrainingWeeks(to: string, count = 6): Promise<TrainingWeekDto[]> {
  const params = new URLSearchParams({ to, count: String(count) })
  const response = await authenticatedFetch(`${apiBase}/api/training/weeks?${params.toString()}`)
  return parseJson<TrainingWeekDto[]>(response)
}

export async function fetchTrainingCoverage(weekStart: string): Promise<CoverageResponse> {
  const params = new URLSearchParams({ weekStart })
  const response = await authenticatedFetch(`${apiBase}/api/training/coverage?${params.toString()}`)
  return parseJson<CoverageResponse>(response)
}
