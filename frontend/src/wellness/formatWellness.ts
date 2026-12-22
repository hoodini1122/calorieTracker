import type { HealthSleepSession } from '../api/client'
import { parseLocalDate, shiftLocalDate } from '../diary/formatDay'
import type { SleepStageSegment } from '../ui/MiniCharts'

export const MOOD_OPTIONS = [
  { score: 1, label: 'Low' },
  { score: 2, label: 'Tired' },
  { score: 3, label: 'Steady' },
  { score: 4, label: 'Good' },
  { score: 5, label: 'Energized' },
] as const

export function formatDuration(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes))
  const h = Math.floor(safe / 60)
  const m = safe % 60
  return `${h}h ${String(m).padStart(2, '0')}m`
}

export function formatInt(value: number): string {
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 }).format(value)
}

export function formatOneDecimal(value: number): string {
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(value)
}

/**
 * Extracts sleep stage segments from a health-service sleep session.
 * Returns null when all four stage fields are missing or sum to zero.
 */
export function extractSleepStages(
  session:
    | Pick<HealthSleepSession, 'deepMinutes' | 'remMinutes' | 'lightMinutes' | 'awakeMinutes'>
    | null
    | undefined,
): SleepStageSegment[] | null {
  if (!session) return null
  const { deepMinutes, remMinutes, lightMinutes, awakeMinutes } = session
  const hasAny =
    deepMinutes != null || remMinutes != null || lightMinutes != null || awakeMinutes != null
  if (!hasAny) return null
  const stages: SleepStageSegment[] = [
    { code: 'deep', label: 'Deep', minutes: Math.max(0, deepMinutes ?? 0) },
    { code: 'rem', label: 'REM', minutes: Math.max(0, remMinutes ?? 0) },
    { code: 'light', label: 'Light', minutes: Math.max(0, lightMinutes ?? 0) },
    { code: 'awake', label: 'Awake', minutes: Math.max(0, awakeMinutes ?? 0) },
  ]
  const total = stages.reduce((sum, stage) => sum + stage.minutes, 0)
  return total > 0 ? stages : null
}

/**
 * Picks the primary sleep session for a local wake date (`YYYY-MM-DD`).
 * Prefers the longest session (main night sleep over naps), tie-breaking on latest endTime.
 */
export function pickSleepSessionForDate(
  sessions: HealthSleepSession[] | null | undefined,
  date: string,
): HealthSleepSession | null {
  if (!sessions || sessions.length === 0) return null
  const matching = sessions.filter((session) => session.localDate === date)
  if (matching.length === 0) return null
  return [...matching].sort((a, b) => {
    const durDiff = (b.durationMinutes ?? -1) - (a.durationMinutes ?? -1)
    if (durDiff !== 0) return durDiff
    return b.endTime.localeCompare(a.endTime)
  })[0]
}

export function computeBmi(weightKg: number, heightCm: number | null | undefined): string | null {
  if (heightCm == null || heightCm <= 0 || weightKg <= 0) return null
  const heightM = heightCm / 100
  return (weightKg / (heightM * heightM)).toFixed(1)
}

export function sleepQualityLabel(score: number | null | undefined): string {
  if (score == null) return 'Logged'
  if (score >= 80) return 'Good'
  if (score >= 60) return 'Fair'
  return 'Low'
}

export function moodLabelForScore(score: number): string {
  return MOOD_OPTIONS.find((item) => item.score === score)?.label ?? 'Logged'
}

/**
 * Converts a local wake date (`YYYY-MM-DD`) and 24h `HH:mm` bedtime/wake strings
 * into UTC ISO timestamps. Bedtime later than wake time rolls back to the prior evening.
 */
export function buildBedWakeIso(
  wakeDate: string,
  bedtime: string,
  wakeTime: string,
): { startedAt: string; endedAt: string } {
  const [bedH, bedM] = bedtime.split(':').map(Number)
  const [wakeH, wakeM] = wakeTime.split(':').map(Number)
  const bedMinutes = bedH * 60 + bedM
  const wakeMinutes = wakeH * 60 + wakeM
  const startDateStr = bedMinutes >= wakeMinutes ? shiftLocalDate(wakeDate, -1) : wakeDate

  const startDate = parseLocalDate(startDateStr)
  startDate.setHours(bedH, bedM, 0, 0)

  const endDate = parseLocalDate(wakeDate)
  endDate.setHours(wakeH, wakeM, 0, 0)

  return {
    startedAt: startDate.toISOString(),
    endedAt: endDate.toISOString(),
  }
}

export function formatTimeShort(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return new Intl.DateTimeFormat(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date)
}

export function buildWeekStrip(activeIso: string, formatLabel: (iso: string) => string) {
  const active = parseLocalDate(activeIso)
  const weekday = active.getDay()
  const mondayOffset = weekday === 0 ? -6 : 1 - weekday
  const monday = new Date(active)
  monday.setDate(active.getDate() + mondayOffset)

  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(monday)
    date.setDate(monday.getDate() + index)
    const year = date.getFullYear()
    const month = String(date.getMonth() + 1).padStart(2, '0')
    const day = String(date.getDate()).padStart(2, '0')
    const iso = `${year}-${month}-${day}`
    return {
      iso,
      day: String(date.getDate()),
      weekday: date.toLocaleDateString(undefined, { weekday: 'short' }).slice(0, 2),
      accessibleLabel: formatLabel(iso),
      active: iso === activeIso,
    }
  })
}
