import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as healthClient from '../../api/client'
import * as trainingClient from '../../api/trainingClient'
import { productionDeleteDeps } from '../../account/productionDeleteDeps'
import * as healthSyncRuntime from '../../health/healthSyncRuntime'
import { THEME_STORAGE_KEY, ThemeProvider, ThemeToggleButton } from '../../theme/theme'
import { clearPlanDraft } from '../../training/planDraftStore'
import { clearStoredWorkoutForUser, WorkoutProvider } from '../../training/workoutStore'
import ActiveWorkoutPage from './ActiveWorkoutPage'
import ExerciseDetailPage from './ExerciseDetailPage'
import ExerciseLibraryPage from './ExerciseLibraryPage'
import PlanEditorPage from './PlanEditorPage'
import TrainingHomePage from './TrainingHomePage'
import WeeklyCoveragePage from './WeeklyCoveragePage'
import WorkoutHistoryPage from './WorkoutHistoryPage'
import WorkoutSummaryPage from './WorkoutSummaryPage'

const EXERCISES: trainingClient.ExerciseDto[] = [
  {
    id: 'bench-press',
    name: 'Bench press',
    equipment: 'BARBELL',
    loadMode: 'TOTAL',
    primary: { group: 'CHEST', label: 'Chest', mapKeys: ['chest'] },
    secondary: [
      { group: 'SHOULDERS', label: 'Shoulders', mapKeys: ['shoulder'] },
      { group: 'TRICEPS', label: 'Triceps', mapKeys: ['tricep'] },
    ],
    defaults: { sets: 3, reps: 8, restSec: 90 },
  },
  {
    id: 'incline-dumbbell-press',
    name: 'Incline dumbbell press',
    equipment: 'DUMBBELLS',
    loadMode: 'PER_HAND',
    primary: { group: 'CHEST', label: 'Chest', mapKeys: ['chest'] },
    secondary: [
      { group: 'SHOULDERS', label: 'Shoulders', mapKeys: ['shoulder'] },
      { group: 'TRICEPS', label: 'Triceps', mapKeys: ['tricep'] },
    ],
    defaults: { sets: 3, reps: 10, restSec: 90 },
  },
  {
    id: 'dumbbell-row',
    name: 'Dumbbell row',
    equipment: 'DUMBBELLS',
    loadMode: 'PER_HAND',
    primary: { group: 'BACK', label: 'Back', mapKeys: ['lats', 'upper'] },
    secondary: [{ group: 'BICEPS', label: 'Biceps', mapKeys: ['bicep'] }],
    defaults: { sets: 3, reps: 10, restSec: 90 },
  },
]

const ACTIVE_SESSION_FIXTURE: trainingClient.WorkoutSessionDto = {
  id: 'sess-push-1',
  status: 'IN_PROGRESS',
  revision: 3,
  planId: 'plan-1',
  planWorkoutId: 'w-push',
  planName: 'Strength split',
  name: 'Push day',
  localDate: '2026-12-22',
  startedAt: '2026-12-22T08:00:00Z',
  finishedAt: null,
  exercises: [
    {
      id: 'se-bench',
      exerciseId: 'bench-press',
      loadMode: 'TOTAL',
      primaryGroup: 'CHEST',
      plannedSets: 3,
      plannedReps: 8,
      restSec: 90,
      sets: [
        { id: 'sb-1', kg: 60, reps: 8, completedAt: '2026-12-22T08:01:00Z' },
        { id: 'sb-2', kg: 60, reps: 8, completedAt: '2026-12-22T08:03:00Z' },
        { id: 'sb-3', kg: 60, reps: 8, completedAt: null },
      ],
    },
    {
      id: 'se-incline',
      exerciseId: 'incline-dumbbell-press',
      loadMode: 'PER_HAND',
      primaryGroup: 'CHEST',
      plannedSets: 3,
      plannedReps: 10,
      restSec: 90,
      sets: [
        { id: 'si-1', kg: 18, reps: 10, completedAt: '2026-12-22T08:10:00Z' },
        { id: 'si-2', kg: 18, reps: 10, completedAt: '2026-12-22T08:12:00Z' },
        { id: 'si-3', kg: 18, reps: 10, completedAt: '2026-12-22T08:14:00Z' },
      ],
    },
  ],
  summary: null,
}

const FINISHED_SESSION_FIXTURE: trainingClient.WorkoutSessionDto = {
  ...ACTIVE_SESSION_FIXTURE,
  status: 'FINISHED',
  finishedAt: '2026-12-22T08:44:12Z',
  summary: {
    durationSec: 2652,
    completedSets: 15,
    plannedSets: 15,
    volumeKg: 4512,
    setsByGroup: [
      { group: 'CHEST', completedSets: 6 },
      { group: 'SHOULDERS', completedSets: 6 },
      { group: 'TRICEPS', completedSets: 3 },
    ],
    personalBests: [
      { exerciseId: 'bench-press', kg: 60, reps: 8, previousKg: 57.5, previousReps: 8 },
    ],
  },
}

function renderTraining(initialPath: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <ThemeProvider>
        <WorkoutProvider userId="test-u1">
          <ThemeToggleButton />
          <MemoryRouter initialEntries={[initialPath]}>
            <Routes>
              <Route path="/training" element={<TrainingHomePage />} />
              <Route path="/training/plans/new" element={<PlanEditorPage />} />
              <Route path="/training/plans/:id" element={<PlanEditorPage />} />
              <Route path="/training/exercises" element={<ExerciseLibraryPage />} />
              <Route path="/training/exercises/:id" element={<ExerciseDetailPage />} />
              <Route path="/training/session" element={<ActiveWorkoutPage />} />
              <Route path="/training/summary/:id" element={<WorkoutSummaryPage />} />
              <Route path="/training/history" element={<WorkoutHistoryPage />} />
              <Route path="/training/coverage" element={<WeeklyCoveragePage />} />
            </Routes>
          </MemoryRouter>
        </WorkoutProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  )
}

describe.each(['day', 'dark'] as const)('Training acceptance checks (T1–T3) [%s theme]', (theme) => {
  beforeEach(() => {
    window.localStorage.clear()
    window.localStorage.setItem(THEME_STORAGE_KEY, theme)
    clearPlanDraft('new')
    clearPlanDraft('plan-60')
    document.documentElement.removeAttribute('data-theme')
    vi.spyOn(trainingClient, 'fetchExercises').mockResolvedValue(EXERCISES)
    vi.spyOn(trainingClient, 'fetchExerciseById').mockImplementation(async (id) => {
      const found = EXERCISES.find((e) => e.id === id)
      if (!found) throw new Error('Not found')
      return found
    })
    vi.spyOn(trainingClient, 'fetchExerciseHistory').mockResolvedValue({
      exerciseId: 'bench-press',
      best: { kg: 60, reps: 8, date: '2026-12-22', sessionId: 'sess-push-1' },
      changeKg: 2.5,
      sessions: [],
    })
    vi.spyOn(trainingClient, 'fetchActiveSession').mockResolvedValue({ session: null })
    vi.spyOn(trainingClient, 'fetchTrainingWeeks').mockResolvedValue([
      {
        weekStart: '2026-12-21',
        weekEnd: '2026-12-27',
        completedWorkouts: 1,
        completedPlannedWorkouts: 1,
        plannedWorkouts: 4,
        durationSec: 2652,
        completedSets: 15,
        volumeKg: 4512,
        completedDates: ['2026-12-22'],
      },
    ])
    vi.spyOn(trainingClient, 'fetchPlans').mockResolvedValue([])
    vi.spyOn(trainingClient, 'saveSession').mockResolvedValue(ACTIVE_SESSION_FIXTURE)
    vi.spyOn(healthClient, 'fetchActivityWindow').mockResolvedValue({
      from: '2026-12-22T08:00:00Z',
      to: '2026-12-22T08:44:12Z',
      heartRate: null,
      activeKcal: null,
      exerciseSessions: [],
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
    window.localStorage.removeItem(THEME_STORAGE_KEY)
    document.documentElement.removeAttribute('data-theme')
  })

  it('T1: creates a plan with muscle-filter preserving selection, checks bench press muscle map + legend, and shows 60 planned primary sets', async () => {
    const createSpy = vi.spyOn(trainingClient, 'createPlan').mockImplementation(async (input) => ({
      id: input.id,
      name: input.name,
      startDate: input.startDate,
      durationWeeks: input.durationWeeks,
      active: true,
      version: 1,
      workouts: input.workouts.map((w) => ({ ...w, estimatedMin: 45, setCount: 6 })),
      summary: { daysPerWeek: input.workouts.length, exerciseCount: 2, setCount: 6, endDate: '2027-01-17', plannedSetsByGroup: [{ group: 'CHEST', sets: 6 }] },
    }))

    renderTraining('/training/plans/new')
    expect(document.documentElement.getAttribute('data-theme')).toBe(theme)
    fireEvent.change(screen.getByLabelText('Plan name'), { target: { value: 'Strength split' } })
    fireEvent.click(screen.getByRole('button', { name: 'Tue' }))
    fireEvent.click(screen.getByRole('button', { name: '+ Add exercises' }))

    // Select Dumbbell row, then filter to Chest -> selection must persist!
    fireEvent.click(await screen.findByRole('button', { name: /Dumbbell row/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Chest' }))
    fireEvent.click(screen.getByRole('button', { name: /Bench press/i }))
    expect(screen.getByTestId('add-selected-exercises-btn')).toHaveTextContent('Add selected (2)')
    fireEvent.click(screen.getByTestId('add-selected-exercises-btn'))
    fireEvent.click(screen.getByRole('button', { name: 'Save plan' }))

    await waitFor(() => expect(createSpy).toHaveBeenCalledTimes(1))
    expect(createSpy.mock.calls[0][0].name).toBe('Strength split')
    expect(createSpy.mock.calls[0][0].workouts.find((w) => w.dayOfWeek === 2)?.exercises).toHaveLength(2)

    // Reopen saved 60-set sample plan, reorder exercises, check total primary sets = 60
    const samplePlan: trainingClient.TrainingPlanDto = {
      id: 'plan-60',
      name: 'Sample 60',
      startDate: '2026-12-07',
      durationWeeks: 6,
      active: true,
      version: 2,
      workouts: [
        {
          id: 'w-push',
          dayOfWeek: 2,
          name: 'Push day',
          exercises: [
            { id: 'pe-1', exerciseId: 'bench-press', sets: 30, reps: 8, restSec: 90, targetKg: 60 },
            { id: 'pe-2', exerciseId: 'incline-dumbbell-press', sets: 30, reps: 10, restSec: 90, targetKg: 18 },
          ],
          estimatedMin: 45,
          setCount: 60,
        },
      ],
      summary: { daysPerWeek: 1, exerciseCount: 2, setCount: 60, endDate: '2027-01-17', plannedSetsByGroup: [{ group: 'CHEST', sets: 60 }] },
    }
    vi.spyOn(trainingClient, 'fetchPlanById').mockResolvedValueOnce(samplePlan)
    const updateSpy = vi.spyOn(trainingClient, 'updatePlan').mockResolvedValueOnce({ ...samplePlan, version: 3 })
    const p = renderTraining('/training/plans/plan-60')
    await waitFor(() => expect(screen.getByTestId('plan-total-sets')).toHaveTextContent('60'))
    fireEvent.click(screen.getByRole('button', { name: 'Move Incline dumbbell press up' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save plan' }))
    await waitFor(() => expect(updateSpy).toHaveBeenCalledTimes(1))
    expect(updateSpy.mock.calls[0][1].workouts[0].exercises.map((e) => e.exerciseId)).toEqual([
      'incline-dumbbell-press',
      'bench-press',
    ])
    p.unmount()

    // Verify account deletion helper clears stored workout for that user only
    window.localStorage.setItem('nutritrack.activeWorkout.del-u', JSON.stringify({ session: ACTIVE_SESSION_FIXTURE, restTimer: null }))
    window.localStorage.setItem('nutritrack.activeWorkout.keep-u', JSON.stringify({ session: ACTIVE_SESSION_FIXTURE, restTimer: null }))
    clearStoredWorkoutForUser('del-u')
    expect(window.localStorage.getItem('nutritrack.activeWorkout.del-u')).toBeNull()
    expect(window.localStorage.getItem('nutritrack.activeWorkout.keep-u')).not.toBeNull()

    // Verify bench press highlights chest (primary) and distinguishes shoulders + triceps (secondary)
    const d = renderTraining('/training/exercises/bench-press')
    expect(await screen.findByTestId('primary-muscle-legend')).toHaveTextContent('Chest')
    expect(screen.getByTestId('secondary-muscle-legend')).toHaveTextContent('Shoulders')
    expect(screen.getByTestId('secondary-muscle-legend')).toHaveTextContent('Triceps')
    const frontSvg = screen.getByTestId('muscle-map-front')
    expect(frontSvg.querySelector('[data-muscle="chest"][data-highlighted="true"]')).toBeTruthy()
    expect(frontSvg.querySelector('[data-muscle="shoulder"][data-highlighted="true"]')).toBeTruthy()
    expect(frontSvg.querySelector('[data-muscle="tricep"][data-highlighted="true"]')).toBeTruthy()
    d.unmount()
  })

  it('T2: logs 3rd bench set (subtotal 1,440 kg), undoes, recompletes, and rest timer survives navigation and theme switch', async () => {
    window.localStorage.setItem(
      'nutritrack.activeWorkout.test-u1',
      JSON.stringify({ session: ACTIVE_SESSION_FIXTURE, restTimer: null }),
    )

    renderTraining('/training/session')
    expect(document.documentElement.getAttribute('data-theme')).toBe(theme)
    expect(await screen.findByTestId('subtotal-bench-press')).toHaveTextContent('960 kg')

    // Complete 3rd set -> 1,440 kg and rest timer starts
    fireEvent.click(await screen.findByRole('button', { name: 'Complete Bench press set 3' }))
    expect(screen.getByTestId('subtotal-bench-press')).toHaveTextContent('1,440 kg')
    expect(screen.getByTestId('rest-timer')).toBeInTheDocument()

    // Undo -> back to 960 kg and timer cleared
    fireEvent.click(screen.getByRole('button', { name: 'Undo Bench press set 3' }))
    expect(screen.getByTestId('subtotal-bench-press')).toHaveTextContent('960 kg')
    expect(screen.queryByTestId('rest-timer')).not.toBeInTheDocument()

    // Recomplete +15s, toggle to the opposite theme, navigate to Bench press detail and back -> persists!
    const otherTheme = theme === 'dark' ? 'day' : 'dark'
    fireEvent.click(screen.getByRole('button', { name: 'Complete Bench press set 3' }))
    fireEvent.click(screen.getByRole('button', { name: '+15s' }))
    fireEvent.click(screen.getAllByTestId('theme-toggle')[0])
    expect(document.documentElement.getAttribute('data-theme')).toBe(otherTheme)
    fireEvent.click(screen.getByRole('link', { name: 'Bench press' }))
    expect(await screen.findByTestId('primary-muscle-legend')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(await screen.findByTestId('rest-timer')).toBeInTheDocument()
    expect(screen.getByTestId('subtotal-bench-press')).toHaveTextContent('1,440 kg')
  })

  it('T3: finished workout shows 15 completed sets, 4,512 kg, one saved session, and coverage keeps planned 60 separate from completed 15', async () => {
    window.localStorage.setItem(
      'nutritrack.activeWorkout.test-u1',
      JSON.stringify({ session: ACTIVE_SESSION_FIXTURE, restTimer: null }),
    )
    vi.spyOn(trainingClient, 'fetchActiveSession').mockResolvedValueOnce({
      session: ACTIVE_SESSION_FIXTURE,
    })
    const finishSpy = vi
      .spyOn(trainingClient, 'finishSession')
      .mockResolvedValueOnce(FINISHED_SESSION_FIXTURE)
    vi.spyOn(trainingClient, 'fetchSessionById').mockResolvedValue(FINISHED_SESSION_FIXTURE)
    vi.spyOn(trainingClient, 'fetchSessionHistory').mockResolvedValue({
      items: [
        {
          id: FINISHED_SESSION_FIXTURE.id,
          name: 'Push day',
          planName: 'Strength split',
          planWorkoutId: 'w-push',
          localDate: '2026-12-22',
          startedAt: '2026-12-22T08:00:00Z',
          durationSec: 2652,
          completedSets: 15,
          volumeKg: 4512,
          firstExerciseId: 'bench-press',
        },
      ],
      nextBefore: null,
    })
    vi.spyOn(trainingClient, 'fetchTrainingCoverage').mockResolvedValue({
      weekStart: '2026-12-21',
      planId: 'plan-1',
      plannedTotal: 60,
      completedTotal: 15,
      groups: [
        { group: 'BACK', plannedSets: 12, completedSets: 0 },
        { group: 'CHEST', plannedSets: 9, completedSets: 6 },
        { group: 'SHOULDERS', plannedSets: 9, completedSets: 6 },
        { group: 'TRICEPS', plannedSets: 3, completedSets: 3 },
      ],
    })

    const s = renderTraining('/training/session')
    expect(document.documentElement.getAttribute('data-theme')).toBe(theme)
    fireEvent.click(await screen.findByRole('button', { name: 'Finish' }))
    await waitFor(() => expect(finishSpy).toHaveBeenCalledTimes(1))
    expect(await screen.findByText('15')).toBeInTheDocument()
    expect(screen.getByText('4,512')).toBeInTheDocument()
    expect(screen.getByTestId('workout-health-window')).toHaveTextContent('Not available')
    s.unmount()

    const h = renderTraining('/training/history')
    expect(await screen.findByText('Push day')).toBeInTheDocument()
    expect(screen.getByText(/4,512 kg/i)).toBeInTheDocument()
    h.unmount()

    const c = renderTraining('/training/coverage?weekStart=2026-12-21')
    expect(await screen.findByTestId('coverage-planned-total')).toHaveTextContent('60')
    expect(screen.getByTestId('coverage-completed-total')).toHaveTextContent('15')
    fireEvent.click(screen.getByRole('tab', { name: 'Completed' }))
    expect(screen.getByTestId('coverage-planned-total')).toHaveTextContent('60')
    expect(screen.getByTestId('coverage-completed-total')).toHaveTextContent('15')
    c.unmount()
  })

  it('N1/N2: new plan starts empty after saving and failed plan load retries without caching a blank draft', async () => {
    const savedPlan: trainingClient.TrainingPlanDto = {
      id: 'plan-new-1',
      name: 'Strength split',
      startDate: '2026-12-07',
      durationWeeks: 6,
      active: true,
      version: 1,
      workouts: [{ id: 'w-1', dayOfWeek: 1, name: 'Day 1', exercises: [] }],
      summary: { daysPerWeek: 1, exerciseCount: 0, setCount: 0, endDate: '2027-01-17', plannedSetsByGroup: [] },
    }
    vi.spyOn(trainingClient, 'createPlan').mockResolvedValueOnce(savedPlan)
    const first = renderTraining('/training/plans/new')
    expect(document.documentElement.getAttribute('data-theme')).toBe(theme)
    fireEvent.change(await screen.findByLabelText('Plan name'), { target: { value: 'Strength split' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save plan' }))
    await waitFor(() => expect(screen.getAllByRole('link', { name: 'New plan' }).length).toBeGreaterThan(0))
    first.unmount()

    const second = renderTraining('/training/plans/new')
    expect((await screen.findByLabelText('Plan name') as HTMLInputElement).value).toBe('')
    second.unmount()

    const fetchPlanSpy = vi
      .spyOn(trainingClient, 'fetchPlanById')
      .mockRejectedValueOnce(new Error('500'))
      .mockResolvedValueOnce(savedPlan)
    const failed = renderTraining('/training/plans/plan-new-1')
    expect(await screen.findByText('Could not load workout plan.')).toBeInTheDocument()
    failed.unmount()

    const retried = renderTraining('/training/plans/plan-new-1')
    await waitFor(() => expect(fetchPlanSpy).toHaveBeenCalledTimes(2))
    await waitFor(() =>
      expect((screen.getByLabelText('Plan name') as HTMLInputElement).value).toBe('Strength split'),
    )
    retried.unmount()
  })

  it('N3: ACTIVE_SESSION_EXISTS TrainingApiError offers Resume and Discard', async () => {
    vi.spyOn(trainingClient, 'startSession').mockRejectedValueOnce(
      new trainingClient.TrainingApiError(
        'Another workout session is already in progress',
        409,
        'ACTIVE_SESSION_EXISTS',
        'sess-other',
      ),
    )
    renderTraining('/training')
    expect(document.documentElement.getAttribute('data-theme')).toBe(theme)
    fireEvent.click(await screen.findByRole('button', { name: 'Quick workout' }))
    expect(await screen.findByRole('button', { name: 'Resume' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Discard' })).toBeInTheDocument()
  })

  it('N4/N5/N5b/N6: reconcile pushes newer local edits, drops closed sessions, and deletion clears workout even if health reset fails', async () => {
    // N5: local revision 9 > server revision 3 -> pushes immediately on startup
    window.localStorage.setItem(
      'nutritrack.activeWorkout.test-u1',
      JSON.stringify({ session: { ...ACTIVE_SESSION_FIXTURE, revision: 9 }, restTimer: null }),
    )
    vi.spyOn(trainingClient, 'fetchActiveSession').mockResolvedValueOnce({
      session: { ...ACTIVE_SESSION_FIXTURE, revision: 3 },
    })
    const saveSpy = vi
      .spyOn(trainingClient, 'saveSession')
      .mockResolvedValueOnce({ ...ACTIVE_SESSION_FIXTURE, revision: 9 })
    const r5 = renderTraining('/training/session')
    expect(document.documentElement.getAttribute('data-theme')).toBe(theme)
    await waitFor(() => expect(saveSpy).toHaveBeenCalledTimes(1), { timeout: 4000 })
    expect(saveSpy.mock.calls[0]?.[1].revision).toBe(9)
    r5.unmount()

    // N5b: server has no active session and session by id is finished -> drops local copy
    vi.spyOn(trainingClient, 'fetchActiveSession').mockResolvedValueOnce({ session: null })
    vi.spyOn(trainingClient, 'fetchSessionById').mockResolvedValueOnce({
      ...ACTIVE_SESSION_FIXTURE,
      status: 'FINISHED',
    })
    const r5b = renderTraining('/training/session')
    await waitFor(
      () => expect(window.localStorage.getItem('nutritrack.activeWorkout.test-u1')).toBeNull(),
      { timeout: 4000 },
    )
    r5b.unmount()

    // N4: SESSION_CLOSED on save drops local copy
    window.localStorage.setItem(
      'nutritrack.activeWorkout.test-u1',
      JSON.stringify({ session: ACTIVE_SESSION_FIXTURE, restTimer: null }),
    )
    vi.spyOn(trainingClient, 'fetchActiveSession').mockResolvedValueOnce({ session: null })
    vi.spyOn(trainingClient, 'fetchSessionById').mockResolvedValueOnce(ACTIVE_SESSION_FIXTURE)
    vi.spyOn(trainingClient, 'saveSession').mockRejectedValueOnce(
      new trainingClient.TrainingApiError('Session is no longer in progress', 409, 'SESSION_CLOSED'),
    )
    const r4 = renderTraining('/training/session')
    fireEvent.click(await screen.findByRole('button', { name: 'Complete Bench press set 3' }))
    await waitFor(
      () => expect(window.localStorage.getItem('nutritrack.activeWorkout.test-u1')).toBeNull(),
      { timeout: 4000 },
    )
    r4.unmount()

    // N6: account deletion clears local workout even when health reset rejects
    window.localStorage.setItem(
      'nutritrack.activeWorkout.test-u1',
      JSON.stringify({ session: ACTIVE_SESSION_FIXTURE, restTimer: null }),
    )
    const resetSpy = vi
      .spyOn(healthSyncRuntime, 'resetLocalHealthState')
      .mockRejectedValueOnce(new Error('lock timeout'))
    await expect(
      productionDeleteDeps(() => {}, new QueryClient()).resetLocalHealthState('test-u1'),
    ).rejects.toThrow('lock timeout')
    expect(window.localStorage.getItem('nutritrack.activeWorkout.test-u1')).toBeNull()
    resetSpy.mockRestore()
  })
})

describe('WorkoutProvider unmount cleanup', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    window.localStorage.clear()
  })

  it('cancels pending debounced autosave on unmount so no save fires after unmount', async () => {
    window.localStorage.setItem(
      'nutritrack.activeWorkout.test-u1',
      JSON.stringify({ session: ACTIVE_SESSION_FIXTURE, restTimer: null }),
    )
    vi.spyOn(trainingClient, 'fetchExercises').mockResolvedValue(EXERCISES)
    vi.spyOn(trainingClient, 'fetchActiveSession').mockResolvedValue({ session: null })
    vi.spyOn(trainingClient, 'fetchSessionById').mockResolvedValue(ACTIVE_SESSION_FIXTURE)
    const saveSpy = vi.spyOn(trainingClient, 'saveSession').mockResolvedValue(ACTIVE_SESSION_FIXTURE)

    const view = renderTraining('/training/session')
    fireEvent.click(await screen.findByRole('button', { name: 'Complete Bench press set 3' }))
    view.unmount()

    await new Promise((r) => setTimeout(r, 750))
    expect(saveSpy).not.toHaveBeenCalled()
    // The edit stays persisted in localStorage for startup reconcile on the next mount.
    const stored = JSON.parse(window.localStorage.getItem('nutritrack.activeWorkout.test-u1')!)
    expect(stored.session.revision).toBe(ACTIVE_SESSION_FIXTURE.revision + 1)
  })
})
