import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { QueryClientContext } from '@tanstack/react-query'
import {
  TrainingApiError,
  discardSession,
  fetchActiveSession,
  fetchSessionById,
  finishSession,
  saveSession,
  type ExerciseDto,
  type SessionExerciseDto,
  type WorkoutSessionDto,
} from '../api/trainingClient'
import { clearAllPlanDrafts } from './planDraftStore'
import { generateUuid } from './volume'

export interface RestTimerState {
  endsAt: number
  durationSec: number
  sessionExerciseId: string
}

interface PersistedWorkoutState {
  session: WorkoutSessionDto
  restTimer: RestTimerState | null
}

interface ScopedWorkoutState extends PersistedWorkoutState {
  ownerUserId: string
}

const WORKOUT_CLEARED_EVENT = 'nutritrack:workout-cleared'

export function activeWorkoutStorageKey(userId: string): string {
  return `nutritrack.activeWorkout.${userId}`
}

export function clearStoredWorkoutForUser(userId: string): void {
  try {
    window.localStorage.removeItem(activeWorkoutStorageKey(userId))
  } catch {
    // ignore storage errors
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(WORKOUT_CLEARED_EVENT, { detail: { userId } }))
  }
}

function readPersisted(userId: string): PersistedWorkoutState | null {
  try {
    const raw = window.localStorage.getItem(activeWorkoutStorageKey(userId))
    if (!raw) return null
    return JSON.parse(raw) as PersistedWorkoutState
  } catch {
    return null
  }
}

function writePersisted(userId: string, state: PersistedWorkoutState | null): void {
  try {
    if (!state) {
      window.localStorage.removeItem(activeWorkoutStorageKey(userId))
    } else {
      window.localStorage.setItem(activeWorkoutStorageKey(userId), JSON.stringify(state))
    }
  } catch {
    // ignore storage errors
  }
}

function isClosedOrMissingError(err: unknown): boolean {
  return err instanceof TrainingApiError && (err.status === 404 || err.code === 'SESSION_CLOSED')
}

interface WorkoutContextValue {
  session: WorkoutSessionDto | null
  restTimer: RestTimerState | null
  restRemainingSec: number
  saving: boolean
  finishing: boolean
  saveError: string | null
  validationError: string | null
  clearValidationError: () => void
  loadSession: (session: WorkoutSessionDto) => void
  updateSet: (sessionExerciseId: string, setId: string, patch: { kg?: number | null; reps?: number | null }) => void
  toggleSetComplete: (sessionExerciseId: string, setId: string) => void
  addSet: (sessionExerciseId: string) => void
  addExerciseToSession: (exercise: ExerciseDto) => void
  addRestSeconds: (seconds: number) => void
  skipRest: () => void
  finishActiveSession: () => Promise<WorkoutSessionDto>
  discardActiveSession: () => Promise<void>
  clearLocal: () => void
}

const WorkoutContext = createContext<WorkoutContextValue | null>(null)

export function WorkoutProvider({
  userId = 'default',
  children,
}: {
  userId?: string
  children: ReactNode
}) {
  const queryClient = useContext(QueryClientContext)

  const [scoped, setScoped] = useState<ScopedWorkoutState | null>(() => {
    const stored = userId !== 'default' ? readPersisted(userId) : null
    return stored ? { ...stored, ownerUserId: userId } : null
  })
  const [loadedUserId, setLoadedUserId] = useState<string>(userId)
  const [nowMs, setNowMs] = useState(() => Date.now())
  const [saving, setSaving] = useState(false)
  const [finishing, setFinishing] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [validationError, setValidationError] = useState<string | null>(null)

  const saveTimerRef = useRef<number | null>(null)
  const finishingRef = useRef(false)
  const failedSaveRef = useRef<WorkoutSessionDto | null>(null)
  const epochRef = useRef(0)
  const loadedUserIdRef = useRef(userId)
  const scopedRef = useRef<ScopedWorkoutState | null>(scoped)

  useEffect(() => {
    scopedRef.current = scoped
  }, [scoped])

  // Always expose ONLY the state belonging to the current userId (never leak A -> B).
  const activeState: PersistedWorkoutState | null =
    scoped && scoped.ownerUserId === userId ? { session: scoped.session, restTimer: scoped.restTimer } : null

  const cancelPendingAutosave = useCallback(() => {
    if (saveTimerRef.current != null) {
      window.clearTimeout(saveTimerRef.current)
      saveTimerRef.current = null
    }
    failedSaveRef.current = null
  }, [])

  // Cancel any pending debounced autosave on unmount; the edit is already in
  // localStorage and startup reconcile sends it on the next mount.
  useEffect(() => {
    return () => {
      cancelPendingAutosave()
      epochRef.current += 1
    }
  }, [cancelPendingAutosave])

  // Handle late-arriving userId ('default' -> 'u1') and account switches ('A' -> 'B')
  // without ever overwriting the incoming user's stored workout with null or A's data.
  useEffect(() => {
    if (userId === loadedUserId) return
    cancelPendingAutosave()
    if (loadedUserId !== 'default') {
      clearAllPlanDrafts()
    }
    epochRef.current += 1
    setSaveError(null)
    setValidationError(null)

    if (userId === 'default') {
      setScoped(null)
    } else {
      const stored = readPersisted(userId)
      setScoped(stored ? { ...stored, ownerUserId: userId } : null)
    }
    loadedUserIdRef.current = userId
    setLoadedUserId(userId)
  }, [userId, loadedUserId, cancelPendingAutosave])

  // Listen for account-deletion clearing event
  useEffect(() => {
    const onCleared = (e: Event) => {
      const detail = (e as CustomEvent<{ userId?: string }>).detail
      if (!detail?.userId || detail.userId === userId) {
        cancelPendingAutosave()
        epochRef.current += 1
        setScoped(null)
        setSaveError(null)
        setValidationError(null)
      }
    }
    window.addEventListener(WORKOUT_CLEARED_EVENT, onCleared)
    return () => window.removeEventListener(WORKOUT_CLEARED_EVENT, onCleared)
  }, [userId, cancelPendingAutosave])

  // Persist strictly to the owning userId ONLY after switching completes.
  const persistState = useCallback(
    (next: ScopedWorkoutState | null, targetUserId: string) => {
      if (targetUserId === 'default') return
      if (next && next.ownerUserId !== targetUserId) return
      writePersisted(targetUserId, next ? { session: next.session, restTimer: next.restTimer } : null)
    },
    [],
  )

  const sendSave = useCallback(
    async (sessionToSave: WorkoutSessionDto, ownerId: string, myEpoch: number) => {
      if (ownerId === 'default') return
      setSaving(true)
      try {
        await saveSession(sessionToSave.id, {
          revision: sessionToSave.revision,
          exercises: sessionToSave.exercises,
        })
        if (epochRef.current !== myEpoch || loadedUserIdRef.current !== ownerId) return
        if (failedSaveRef.current?.id === sessionToSave.id && failedSaveRef.current.revision <= sessionToSave.revision) {
          failedSaveRef.current = null
        }
        setSaveError(null)
      } catch (err) {
        if (epochRef.current !== myEpoch || loadedUserIdRef.current !== ownerId) return
        if (isClosedOrMissingError(err)) {
          cancelPendingAutosave()
          setScoped(null)
          writePersisted(ownerId, null)
          setSaveError('This workout is no longer active on the server.')
          return
        }
        failedSaveRef.current = sessionToSave
        setSaveError(err instanceof Error ? err.message : 'Save failed')
      } finally {
        if (epochRef.current === myEpoch) {
          setSaving(false)
        }
      }
    },
    [cancelPendingAutosave],
  )

  // Retry failed autosave automatically when reconnecting ('online')
  useEffect(() => {
    const onOnline = () => {
      const pending = failedSaveRef.current
      if (pending && loadedUserIdRef.current !== 'default') {
        void sendSave(pending, loadedUserIdRef.current, epochRef.current)
      }
    }
    window.addEventListener('online', onOnline)
    return () => window.removeEventListener('online', onOnline)
  }, [sendSave])

  // Startup reconcile in the store per training-service-contract §6
  useEffect(() => {
    if (userId === 'default' || loadedUserId !== userId) return
    const myEpoch = epochRef.current
    const targetUser = userId
    let cancelled = false

    fetchActiveSession()
      .then(({ session: serverSession }) => {
        if (cancelled || epochRef.current !== myEpoch || loadedUserIdRef.current !== targetUser) return
        const currentScoped = scopedRef.current
        const ownPrev = currentScoped && currentScoped.ownerUserId === targetUser ? currentScoped : null
        if (!serverSession) {
          if (!ownPrev) return
          const localSession = ownPrev.session
          void fetchSessionById(localSession.id)
            .then((remote) => {
              if (cancelled || epochRef.current !== myEpoch || loadedUserIdRef.current !== targetUser) return
              if (remote && typeof remote.status === 'string' && remote.status !== 'IN_PROGRESS') {
                cancelPendingAutosave()
                setScoped((prev) =>
                  prev && prev.ownerUserId === targetUser && prev.session.id === localSession.id ? null : prev,
                )
                writePersisted(targetUser, null)
              } else if (remote && typeof remote.revision === 'number' && localSession.revision > remote.revision) {
                void sendSave(localSession, targetUser, myEpoch)
              }
            })
            .catch((err) => {
              if (cancelled || epochRef.current !== myEpoch || loadedUserIdRef.current !== targetUser) return
              if (isClosedOrMissingError(err)) {
                cancelPendingAutosave()
                setScoped((prev) =>
                  prev && prev.ownerUserId === targetUser && prev.session.id === localSession.id ? null : prev,
                )
                writePersisted(targetUser, null)
              } else {
                failedSaveRef.current = localSession
              }
            })
          return
        }
        if (!ownPrev) {
          const next: ScopedWorkoutState = { session: serverSession, restTimer: null, ownerUserId: targetUser }
          persistState(next, targetUser)
          setScoped(next)
          return
        }
        if (ownPrev.session.id === serverSession.id && serverSession.revision > ownPrev.session.revision) {
          const next: ScopedWorkoutState = {
            session: serverSession,
            restTimer: ownPrev.restTimer,
            ownerUserId: targetUser,
          }
          persistState(next, targetUser)
          setScoped(next)
          return
        }
        if (ownPrev.session.id === serverSession.id && ownPrev.session.revision > serverSession.revision) {
          void sendSave(ownPrev.session, targetUser, myEpoch)
        }
      })
      .catch(() => {
        // Offline at startup: keep local copy untouched.
      })

    return () => {
      cancelled = true
    }
  }, [userId, loadedUserId, persistState, cancelPendingAutosave, sendSave])

  // Wall-clock elapsed timer tick (derives from endsAt - Date.now(), never counts ticks)
  useEffect(() => {
    if (!activeState?.restTimer) return
    const tick = () => setNowMs(Date.now())
    tick()
    const id = window.setInterval(tick, 1000)
    const onVisible = () => {
      if (document.visibilityState === 'visible') tick()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearInterval(id)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [activeState?.restTimer?.endsAt])

  const scheduleAutosave = useCallback(
    (nextSession: WorkoutSessionDto, ownerId: string) => {
      if (saveTimerRef.current != null) window.clearTimeout(saveTimerRef.current)
      const myEpoch = epochRef.current
      failedSaveRef.current = nextSession
      saveTimerRef.current = window.setTimeout(() => {
        saveTimerRef.current = null
        void sendSave(nextSession, ownerId, myEpoch)
      }, 600)
    },
    [sendSave],
  )

  const mutateSession = useCallback(
    (
      updater: (prev: WorkoutSessionDto) => WorkoutSessionDto,
      timerUpdater?: (prev: RestTimerState | null, updated: WorkoutSessionDto) => RestTimerState | null,
    ) => {
      const ownerId = loadedUserIdRef.current
      setScoped((prev) => {
        if (!prev || prev.ownerUserId !== ownerId) return prev
        const nextCore = updater(prev.session)
        const nextSession: WorkoutSessionDto = {
          ...nextCore,
          revision: prev.session.revision + 1,
        }
        const nextTimer = timerUpdater ? timerUpdater(prev.restTimer, nextSession) : prev.restTimer
        const nextScoped: ScopedWorkoutState = {
          session: nextSession,
          restTimer: nextTimer,
          ownerUserId: ownerId,
        }
        persistState(nextScoped, ownerId)
        scheduleAutosave(nextSession, ownerId)
        return nextScoped
      })
    },
    [persistState, scheduleAutosave],
  )

  const loadSession = useCallback(
    (incoming: WorkoutSessionDto) => {
      const ownerId = loadedUserIdRef.current
      setSaveError(null)
      setValidationError(null)
      setScoped((prev) => {
        const ownPrev = prev && prev.ownerUserId === ownerId ? prev : null
        if (
          ownPrev &&
          ownPrev.session.id === incoming.id &&
          ownPrev.session.revision > incoming.revision
        ) {
          return ownPrev
        }
        const nextScoped: ScopedWorkoutState = {
          session: incoming,
          restTimer: ownPrev?.session.id === incoming.id ? ownPrev.restTimer : null,
          ownerUserId: ownerId,
        }
        persistState(nextScoped, ownerId)
        return nextScoped
      })
    },
    [persistState],
  )

  const updateSet = useCallback(
    (sessionExerciseId: string, setId: string, patch: { kg?: number | null; reps?: number | null }) => {
      setValidationError(null)
      mutateSession((prev) => ({
        ...prev,
        exercises: prev.exercises.map((ex) =>
          ex.id !== sessionExerciseId
            ? ex
            : {
                ...ex,
                sets: ex.sets.map((s) => {
                  if (s.id !== setId) return s
                  const merged = { ...s, ...patch }
                  // Clearing kg or setting reps < 1 uncompletes the set so server never gets INCOMPLETE_SET.
                  const invalid =
                    (merged.kg == null && ex.loadMode !== 'BODYWEIGHT') ||
                    merged.reps == null ||
                    !Number.isFinite(merged.reps) ||
                    merged.reps < 1
                  return invalid ? { ...merged, completedAt: null } : merged
                }),
              },
        ),
      }))
    },
    [mutateSession],
  )

  const toggleSetComplete = useCallback(
    (sessionExerciseId: string, setId: string) => {
      const currentSession = activeState?.session
      if (!currentSession) return
      const ex = currentSession.exercises.find((e) => e.id === sessionExerciseId)
      const target = ex?.sets.find((s) => s.id === setId)
      if (!ex || !target) return

      // Validate BEFORE completing: require kg (0 allowed/defaulted only for BODYWEIGHT) and reps >= 1.
      if (!target.completedAt) {
        const effectiveKg = target.kg ?? (ex.loadMode === 'BODYWEIGHT' ? 0 : null)
        if (effectiveKg == null || !Number.isFinite(effectiveKg) || effectiveKg < 0) {
          setValidationError('Enter a weight (kg) before completing this set.')
          return
        }
        if (target.reps == null || !Number.isFinite(target.reps) || target.reps < 1) {
          setValidationError('Enter reps (1 or more) before completing this set.')
          return
        }
      }

      setValidationError(null)
      const isCompleting = !target.completedAt

      mutateSession(
        (prev) => ({
          ...prev,
          exercises: prev.exercises.map((e) => {
            if (e.id !== sessionExerciseId) return e
            return {
              ...e,
              sets: e.sets.map((s) => {
                if (s.id !== setId) return s
                if (!isCompleting) {
                  return { ...s, completedAt: null }
                }
                const kg = s.kg ?? (e.loadMode === 'BODYWEIGHT' ? 0 : null)
                return { ...s, kg, completedAt: new Date().toISOString() }
              }),
            }
          }),
        }),
        (prevTimer) => {
          if (!isCompleting) {
            // Item 15: only clear the rest timer if it belongs to this exercise.
            return prevTimer?.sessionExerciseId === sessionExerciseId ? null : prevTimer
          }
          if (ex.restSec > 0) {
            return {
              endsAt: Date.now() + ex.restSec * 1000,
              durationSec: ex.restSec,
              sessionExerciseId: ex.id,
            }
          }
          return prevTimer
        },
      )
      setNowMs(Date.now())
    },
    [activeState?.session, mutateSession],
  )

  const addSet = useCallback(
    (sessionExerciseId: string) => {
      mutateSession((prev) => ({
        ...prev,
        exercises: prev.exercises.map((ex) => {
          if (ex.id !== sessionExerciseId) return ex
          const last = ex.sets[ex.sets.length - 1]
          return {
            ...ex,
            sets: [
              ...ex.sets,
              {
                id: generateUuid(),
                kg: last?.kg ?? (ex.loadMode === 'BODYWEIGHT' ? 0 : null),
                reps: last?.reps ?? ex.plannedReps ?? 10,
                completedAt: null,
              },
            ],
          }
        }),
      }))
    },
    [mutateSession],
  )

  const addExerciseToSession = useCallback(
    (exercise: ExerciseDto) => {
      mutateSession((prev) => {
        const entry: SessionExerciseDto = {
          id: generateUuid(),
          exerciseId: exercise.id,
          loadMode: exercise.loadMode,
          primaryGroup: exercise.primary.group,
          plannedSets: 0,
          plannedReps: exercise.defaults.reps,
          restSec: exercise.defaults.restSec,
          sets: [
            {
              id: generateUuid(),
              kg: exercise.loadMode === 'BODYWEIGHT' ? 0 : null,
              reps: exercise.defaults.reps,
              completedAt: null,
            },
          ],
        }
        return { ...prev, exercises: [...prev.exercises, entry] }
      })
    },
    [mutateSession],
  )

  const addRestSeconds = useCallback(
    (seconds: number) => {
      const ownerId = loadedUserIdRef.current
      setScoped((prev) => {
        if (!prev || prev.ownerUserId !== ownerId || !prev.restTimer) return prev
        const baseEnd = Math.max(Date.now(), prev.restTimer.endsAt)
        const nextScoped: ScopedWorkoutState = {
          ...prev,
          restTimer: {
            ...prev.restTimer,
            endsAt: baseEnd + seconds * 1000,
            durationSec: prev.restTimer.durationSec + seconds,
          },
        }
        persistState(nextScoped, ownerId)
        return nextScoped
      })
      setNowMs(Date.now())
    },
    [persistState],
  )

  const skipRest = useCallback(() => {
    const ownerId = loadedUserIdRef.current
    setScoped((prev) => {
      if (!prev || prev.ownerUserId !== ownerId) return prev
      const nextScoped: ScopedWorkoutState = { ...prev, restTimer: null }
      persistState(nextScoped, ownerId)
      return nextScoped
    })
  }, [persistState])

  const clearActiveQueryCache = useCallback(async () => {
    if (!queryClient) return
    await queryClient.cancelQueries({ queryKey: ['training', 'session', 'active'] })
    queryClient.setQueryData(['training', 'session', 'active'], { session: null })
  }, [queryClient])

  const finishActiveSession = useCallback(async (): Promise<WorkoutSessionDto> => {
    const current = activeState?.session
    if (!current) throw new Error('No active workout')
    if (finishingRef.current) return current
    finishingRef.current = true
    setFinishing(true)
    setSaveError(null)
    cancelPendingAutosave()
    const ownerId = loadedUserIdRef.current
    try {
      const finished = await finishSession(current.id, {
        revision: current.revision,
        finishedAt: new Date().toISOString(),
        exercises: current.exercises,
      })
      epochRef.current += 1
      setScoped(null)
      writePersisted(ownerId, null)
      await clearActiveQueryCache()
      return finished
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Could not finish workout')
      throw err
    } finally {
      finishingRef.current = false
      setFinishing(false)
    }
  }, [activeState?.session, cancelPendingAutosave, clearActiveQueryCache])

  const discardActiveSession = useCallback(async () => {
    const current = activeState?.session
    if (!current) return
    cancelPendingAutosave()
    const ownerId = loadedUserIdRef.current
    await discardSession(current.id)
    epochRef.current += 1
    setScoped(null)
    writePersisted(ownerId, null)
    await clearActiveQueryCache()
  }, [activeState?.session, cancelPendingAutosave, clearActiveQueryCache])

  const clearLocal = useCallback(() => {
    cancelPendingAutosave()
    epochRef.current += 1
    const ownerId = loadedUserIdRef.current
    setScoped(null)
    if (ownerId !== 'default') {
      writePersisted(ownerId, null)
    }
  }, [cancelPendingAutosave])

  const clearValidationError = useCallback(() => setValidationError(null), [])

  const restRemainingSec = activeState?.restTimer
    ? Math.max(0, Math.ceil((activeState.restTimer.endsAt - nowMs) / 1000))
    : 0

  const value = useMemo<WorkoutContextValue>(
    () => ({
      session: activeState?.session ?? null,
      restTimer: activeState?.restTimer ?? null,
      restRemainingSec,
      saving,
      finishing,
      saveError,
      validationError,
      clearValidationError,
      loadSession,
      updateSet,
      toggleSetComplete,
      addSet,
      addExerciseToSession,
      addRestSeconds,
      skipRest,
      finishActiveSession,
      discardActiveSession,
      clearLocal,
    }),
    [
      activeState,
      restRemainingSec,
      saving,
      finishing,
      saveError,
      validationError,
      clearValidationError,
      loadSession,
      updateSet,
      toggleSetComplete,
      addSet,
      addExerciseToSession,
      addRestSeconds,
      skipRest,
      finishActiveSession,
      discardActiveSession,
      clearLocal,
    ],
  )

  return <WorkoutContext.Provider value={value}>{children}</WorkoutContext.Provider>
}

export function useWorkout(): WorkoutContextValue {
  const ctx = useContext(WorkoutContext)
  if (!ctx) throw new Error('useWorkout must be used within WorkoutProvider')
  return ctx
}
