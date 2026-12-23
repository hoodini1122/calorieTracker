import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react'
import type { V5VitalMetricId } from '../api/client'

interface SleepInspectionContextValue {
  metric: V5VitalMetricId | null
  movement: boolean
  inspectedAt: string | null
  selectMetric: (metric: V5VitalMetricId | null) => void
  toggleMetric: (metric: V5VitalMetricId) => void
  toggleMovement: () => void
  setInspectedAt: (instantIso: string | null) => void
  clampInspectedToDomain: (startIso: string, endIso: string) => void
}

const SleepInspectionContext = createContext<SleepInspectionContextValue | null>(null)

export function SleepInspectionProvider({ children }: { children: ReactNode }) {
  const [metric, setMetric] = useState<V5VitalMetricId | null>(null)
  const [movement, setMovement] = useState(false)
  const [inspectedAt, setInspectedAtState] = useState<string | null>(null)

  const selectMetric = useCallback((next: V5VitalMetricId | null) => {
    setMetric(next)
    if (next !== null) setMovement(false)
  }, [])

  const toggleMetric = useCallback((target: V5VitalMetricId) => {
    setMetric((prev) => {
      if (prev === target) {
        return null
      }
      setMovement(false)
      return target
    })
  }, [])

  const toggleMovement = useCallback(() => {
    setMovement((prev) => {
      const next = !prev
      if (next) setMetric(null)
      return next
    })
  }, [])

  const setInspectedAt = useCallback((instantIso: string | null) => {
    setInspectedAtState(instantIso)
  }, [])

  const clampInspectedToDomain = useCallback((startIso: string, endIso: string) => {
    const startMs = Date.parse(startIso)
    const endMs = Date.parse(endIso)
    setInspectedAtState((prev) => {
      if (!prev) return null
      const ms = Date.parse(prev)
      if (!Number.isFinite(ms) || ms < startMs || ms > endMs) return null
      return prev
    })
  }, [])

  const value = useMemo<SleepInspectionContextValue>(
    () => ({
      metric,
      movement,
      inspectedAt,
      selectMetric,
      toggleMetric,
      toggleMovement,
      setInspectedAt,
      clampInspectedToDomain,
    }),
    [metric, movement, inspectedAt, selectMetric, toggleMetric, toggleMovement, setInspectedAt, clampInspectedToDomain],
  )

  return (
    <SleepInspectionContext.Provider value={value}>
      {children}
    </SleepInspectionContext.Provider>
  )
}

export function useSleepInspection(): SleepInspectionContextValue {
  const ctx = useContext(SleepInspectionContext)
  if (!ctx) {
    throw new Error('useSleepInspection must be used within SleepInspectionProvider')
  }
  return ctx
}
