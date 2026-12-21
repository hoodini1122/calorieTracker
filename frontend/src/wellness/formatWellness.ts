import { parseLocalDate, shiftLocalDate } from '../diary/formatDay'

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
