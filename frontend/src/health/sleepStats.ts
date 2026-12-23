import type { V5SleepNight, V5SleepNightDay } from '../api/client'

export type SleepStageKey = 'AWAKE' | 'REM' | 'LIGHT' | 'DEEP'

export interface SleepSummaryStats {
  inBedSec: number
  asleepSec: number
  targetSec: number | null
  /** Unclamped percentage (e.g. 96.25 or 104.2), or null when goal unavailable. */
  goalProgressPct: number | null
  /** Clamped 0..100 for bar width rendering. */
  goalBarPct: number
  /** 1-decimal efficiency = 100 * asleep / inBed, or null when stages unusable / inBed = 0. */
  efficiencyPct: number | null
  usableStages: boolean
  /** Each percentage computed against inBedSec and rounded to 1 decimal independently. */
  stagePct: Record<SleepStageKey, number> | null
}

export interface SleepDebtNightEntry {
  wakeDate: string
  asleepMin: number | null
  targetMin: number
  source: 'HEALTH_CONNECT' | 'MANUAL' | 'MISSING'
  deltaMin: number | null // positive = shortfall, negative = surplus
}

export interface SleepDebtResult {
  coveredCount: number
  requiredCount: number
  status: 'complete' | 'partial' | 'insufficient'
  totalAsleepMin: number
  totalTargetMin: number
  shortfallMin: number
  surplusMin: number
  /** Clamped >= 0 net debt, or null when status === 'insufficient'. */
  debtMin: number | null
  nights: SleepDebtNightEntry[]
}

export function roundTo1(value: number): number {
  return Math.round(value * 10) / 10
}

export function roundTo2(value: number): number {
  return Math.round(value * 100) / 100
}

export function formatMinutesHm(totalMinutes: number): string {
  const rounded = Math.round(Math.max(0, totalMinutes))
  const h = Math.floor(rounded / 60)
  const m = rounded % 60
  return `${h}h ${m}m`
}

export function formatSecondsHm(totalSeconds: number): string {
  return formatMinutesHm(totalSeconds / 60)
}

export function formatSecondsLong(totalSeconds: number): string {
  const rounded = Math.round(Math.max(0, totalSeconds) / 60)
  const h = Math.floor(rounded / 60)
  const m = rounded % 60
  if (h === 0) return `${m} min`
  if (m === 0) return `${h} h`
  return `${h} h ${m} min`
}

/**
 * Per v5-architecture §3:
 * Usable stages require asleepBasis === 'STAGES' AND unknownSec <= 5% of inBedSec.
 */
export function hasUsableStages(night: V5SleepNight | null | undefined): boolean {
  if (!night || night.inBedSec <= 0) return false
  if (night.asleepBasis !== 'STAGES') return false
  return night.stageSec.UNKNOWN <= 0.05 * night.inBedSec
}

export function computeSleepSummaryStats(
  night: V5SleepNight,
  targetMin: number | null,
): SleepSummaryStats {
  const inBedSec = Math.max(0, night.inBedSec)
  const asleepSec = Math.max(0, night.asleepSec)
  const targetSec = targetMin != null && Number.isFinite(targetMin) && targetMin > 0 ? Math.round(targetMin * 60) : null
  const usableStages = hasUsableStages(night)

  const goalProgressPct = targetSec != null && targetSec > 0 ? roundTo2((asleepSec / targetSec) * 100) : null
  const goalBarPct = goalProgressPct == null ? 0 : Math.max(0, Math.min(100, goalProgressPct))

  const efficiencyPct =
    usableStages && inBedSec > 0 ? roundTo1((asleepSec / inBedSec) * 100) : null

  const stagePct =
    usableStages && inBedSec > 0
      ? {
          AWAKE: roundTo1((night.stageSec.AWAKE / inBedSec) * 100),
          REM: roundTo1((night.stageSec.REM / inBedSec) * 100),
          LIGHT: roundTo1((night.stageSec.LIGHT / inBedSec) * 100),
          DEEP: roundTo1((night.stageSec.DEEP / inBedSec) * 100),
        }
      : null

  return {
    inBedSec,
    asleepSec,
    targetSec,
    goalProgressPct,
    goalBarPct,
    efficiencyPct,
    usableStages,
    stagePct,
  }
}

/**
 * Per v5-architecture §2:
 * Over the seven wake dates before the selected one, sum(stage) / sum(inBed)
 * over nights with usable stages. Null if there are none.
 */
export function computePreviousWeekStageMarkers(
  nights: V5SleepNightDay[],
): Record<SleepStageKey, number> | null {
  let totalInBed = 0
  const sums: Record<SleepStageKey, number> = { AWAKE: 0, REM: 0, LIGHT: 0, DEEP: 0 }

  for (const day of nights) {
    if (!hasUsableStages(day.night)) continue
    const n = day.night!
    totalInBed += n.inBedSec
    sums.AWAKE += n.stageSec.AWAKE
    sums.REM += n.stageSec.REM
    sums.LIGHT += n.stageSec.LIGHT
    sums.DEEP += n.stageSec.DEEP
  }

  if (totalInBed <= 0) return null
  return {
    AWAKE: roundTo1((sums.AWAKE / totalInBed) * 100),
    REM: roundTo1((sums.REM / totalInBed) * 100),
    LIGHT: roundTo1((sums.LIGHT / totalInBed) * 100),
    DEEP: roundTo1((sums.DEEP / totalInBed) * 100),
  }
}

/**
 * Source order per wake date: Health Connect night → longest manual diary log → missing.
 * Debt over 7 wake dates ending on D:
 * - covered = HC night (STAGES usable or SESSION) or manual night
 * - balance = sum(goal - asleep) over covered
 * - debt = max(0, balance)
 * - 7 covered -> complete, 4..6 -> partial ("n of 7 nights"), 0..3 -> insufficient (no number)
 */
export function computeSleepDebt(
  dates7: string[],
  hcByDate: Map<string, V5SleepNight | null>,
  manualMinByDate: Map<string, number | null>,
  targetMin: number,
): SleepDebtResult {
  const nights: SleepDebtNightEntry[] = []
  let coveredCount = 0
  let totalAsleepMin = 0
  let shortfallMin = 0
  let surplusMin = 0

  for (const wakeDate of dates7) {
    const hc = hcByDate.get(wakeDate) ?? null
    const manualMin = manualMinByDate.get(wakeDate) ?? null

    if (hc && (hasUsableStages(hc) || hc.asleepBasis === 'SESSION')) {
      const asleepMin = hc.asleepSec / 60
      const delta = targetMin - asleepMin
      coveredCount += 1
      totalAsleepMin += asleepMin
      if (delta > 0) shortfallMin += delta
      else if (delta < 0) surplusMin += -delta
      nights.push({ wakeDate, asleepMin, targetMin, source: 'HEALTH_CONNECT', deltaMin: delta })
    } else if (manualMin != null && manualMin > 0) {
      const delta = targetMin - manualMin
      coveredCount += 1
      totalAsleepMin += manualMin
      if (delta > 0) shortfallMin += delta
      else if (delta < 0) surplusMin += -delta
      nights.push({ wakeDate, asleepMin: manualMin, targetMin, source: 'MANUAL', deltaMin: delta })
    } else {
      nights.push({ wakeDate, asleepMin: null, targetMin, source: 'MISSING', deltaMin: null })
    }
  }

  const totalTargetMin = coveredCount * targetMin
  const balance = shortfallMin - surplusMin
  const status: SleepDebtResult['status'] =
    coveredCount >= 7 ? 'complete' : coveredCount >= 4 ? 'partial' : 'insufficient'

  return {
    coveredCount,
    requiredCount: 7,
    status,
    totalAsleepMin: Math.round(totalAsleepMin),
    totalTargetMin: Math.round(totalTargetMin),
    shortfallMin: Math.round(shortfallMin),
    surplusMin: Math.round(surplusMin),
    debtMin: status === 'insufficient' ? null : Math.max(0, Math.round(balance)),
    nights,
  }
}
