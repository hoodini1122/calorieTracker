import type { DaySummary, WeightLog } from '../../api/client'
import type { SleepStageSegment } from '../../ui/MiniCharts'

export type SleepQualityLabel = 'Good' | 'Fair' | 'Low'
export type MoodLabel = 'Energized' | 'Good' | 'Steady' | 'Tired'

export type SleepDayMock = {
  date: string
  dayLabel: string
  weekday: string
  dayNumber: string
  bedtime: string
  wakeTime: string
  durationMin: number
  targetMin: number
  qualityScore: number
  qualityLabel: SleepQualityLabel
  consistencyPercent: number
  stages: SleepStageSegment[]
  note: string
}

export type HealthDayMock = {
  date: string
  steps: number
  stepsTarget: number
  activeMin: number
  activeTarget: number
  waterMl: number
  waterTargetMl: number
  rhrBpm: number
  hrvMs: number
  moodScore: number
  moodLabel: MoodLabel
  note: string
}

export type WellnessPreviewDay = {
  date: string
  weekday: string
  dayNumber: string
  dayLabel: string
  stateTag: string
  summary: DaySummary
  health: HealthDayMock
  sleep: SleepDayMock
}

export const PREVIEW_WEIGHT_HISTORY: WeightLog[] = [
  { id: 'pw1', weightKg: 73.2, measuredAt: '2026-07-02T07:45:00Z' },
  { id: 'pw2', weightKg: 72.9, measuredAt: '2026-07-06T07:40:00Z' },
  { id: 'pw3', weightKg: 72.7, measuredAt: '2026-07-10T07:50:00Z' },
  { id: 'pw4', weightKg: 72.4, measuredAt: '2026-07-14T07:42:00Z' },
  { id: 'pw5', weightKg: 72.1, measuredAt: '2026-07-18T07:38:00Z' },
  { id: 'pw6', weightKg: 71.9, measuredAt: '2026-07-20T07:45:00Z' },
  { id: 'pw7', weightKg: 71.8, measuredAt: '2026-07-22T07:40:00Z' },
]

export const PREVIEW_HEIGHT_CM = 176

function buildSummary(
  date: string,
  kcal: number,
  protein: number,
  carbs: number,
  fat: number,
  waterMl: number,
  vitScale: number,
): DaySummary {
  return {
    date,
    totals: [
      { code: 'energy_kcal', amount: kcal, unit: 'kcal', target: 1840 },
      { code: 'protein', amount: protein, unit: 'g', target: 120 },
      { code: 'carbohydrates', amount: carbs, unit: 'g', target: 180 },
      { code: 'fat', amount: fat, unit: 'g', target: 60 },
      { code: 'vitamin_a', amount: Math.round(820 * vitScale), unit: 'ug', target: 1000 },
      { code: 'vitamin_c', amount: Math.round(90 * vitScale), unit: 'mg', target: 80 },
      { code: 'vitamin_d', amount: Number((10 * vitScale).toFixed(1)), unit: 'ug', target: 15 },
      { code: 'vitamin_b12', amount: Number((2.1 * vitScale).toFixed(1)), unit: 'ug', target: 2.4 },
      { code: 'iron', amount: Number((8.0 * vitScale).toFixed(1)), unit: 'mg', target: 10 },
      { code: 'calcium', amount: Math.round(880 * vitScale), unit: 'mg', target: 1000 },
      { code: 'magnesium', amount: Math.round(280 * vitScale), unit: 'mg', target: 400 },
      { code: 'potassium', amount: Math.round(2900 * vitScale), unit: 'mg', target: 3400 },
    ],
    water: { amountMl: waterMl, targetMl: 2500 },
  }
}

export const WELLNESS_PREVIEW_DAYS: WellnessPreviewDay[] = [
  {
    date: '2026-07-16',
    weekday: 'Th',
    dayNumber: '16',
    dayLabel: 'Thu, Jul 16',
    stateTag: 'Balanced',
    summary: buildSummary('2026-07-16', 1760, 114, 172, 56, 2200, 0.95),
    health: {
      date: '2026-07-16',
      steps: 8940,
      stepsTarget: 10000,
      activeMin: 41,
      activeTarget: 45,
      waterMl: 2200,
      waterTargetMl: 2500,
      rhrBpm: 59,
      hrvMs: 58,
      moodScore: 4,
      moodLabel: 'Good',
      note: 'Steady afternoon walk pushed steps near target.',
    },
    sleep: {
      date: '2026-07-16',
      dayLabel: 'Thu, Jul 16',
      weekday: 'Th',
      dayNumber: '16',
      bedtime: '23:25',
      wakeTime: '07:05',
      durationMin: 440,
      targetMin: 480,
      qualityScore: 79,
      qualityLabel: 'Fair',
      consistencyPercent: 78,
      stages: [
        { code: 'deep', label: 'Deep', minutes: 74 },
        { code: 'rem', label: 'REM', minutes: 102 },
        { code: 'light', label: 'Light', minutes: 264 },
        { code: 'awake', label: 'Awake', minutes: 20 },
      ],
      note: 'Consistent wake time; 40m shy of your 8h goal.',
    },
  },
  {
    date: '2026-07-17',
    weekday: 'Fr',
    dayNumber: '17',
    dayLabel: 'Fri, Jul 17',
    stateTag: 'Low sleep',
    summary: buildSummary('2026-07-17', 1940, 96, 210, 68, 1500, 0.72),
    health: {
      date: '2026-07-17',
      steps: 6420,
      stepsTarget: 10000,
      activeMin: 22,
      activeTarget: 45,
      waterMl: 1500,
      waterTargetMl: 2500,
      rhrBpm: 63,
      hrvMs: 46,
      moodScore: 2,
      moodLabel: 'Tired',
      note: 'Lighter movement day following a shorter night.',
    },
    sleep: {
      date: '2026-07-17',
      dayLabel: 'Fri, Jul 17',
      weekday: 'Fr',
      dayNumber: '17',
      bedtime: '00:48',
      wakeTime: '06:55',
      durationMin: 342,
      targetMin: 480,
      qualityScore: 56,
      qualityLabel: 'Low',
      consistencyPercent: 48,
      stages: [
        { code: 'deep', label: 'Deep', minutes: 48 },
        { code: 'rem', label: 'REM', minutes: 72 },
        { code: 'light', label: 'Light', minutes: 222 },
        { code: 'awake', label: 'Awake', minutes: 25 },
      ],
      note: 'Late bedtime pushed sleep debt up. An earlier wind-down helps recover HRV.',
    },
  },
  {
    date: '2026-07-18',
    weekday: 'Sa',
    dayNumber: '18',
    dayLabel: 'Sat, Jul 18',
    stateTag: 'Strong recovery',
    summary: buildSummary('2026-07-18', 1810, 122, 178, 54, 2600, 1.08),
    health: {
      date: '2026-07-18',
      steps: 12350,
      stepsTarget: 10000,
      activeMin: 68,
      activeTarget: 45,
      waterMl: 2600,
      waterTargetMl: 2500,
      rhrBpm: 56,
      hrvMs: 68,
      moodScore: 5,
      moodLabel: 'Energized',
      note: 'Goal exceeded on steps, active minutes, and hydration.',
    },
    sleep: {
      date: '2026-07-18',
      dayLabel: 'Sat, Jul 18',
      weekday: 'Sa',
      dayNumber: '18',
      bedtime: '23:02',
      wakeTime: '07:28',
      durationMin: 492,
      targetMin: 480,
      qualityScore: 91,
      qualityLabel: 'Good',
      consistencyPercent: 92,
      stages: [
        { code: 'deep', label: 'Deep', minutes: 96 },
        { code: 'rem', label: 'REM', minutes: 126 },
        { code: 'light', label: 'Light', minutes: 270 },
        { code: 'awake', label: 'Awake', minutes: 14 },
      ],
      note: 'Strong rebound night with high deep and REM sleep.',
    },
  },
  {
    date: '2026-07-19',
    weekday: 'Su',
    dayNumber: '19',
    dayLabel: 'Sun, Jul 19',
    stateTag: 'Restful',
    summary: buildSummary('2026-07-19', 1690, 108, 162, 52, 2100, 0.9),
    health: {
      date: '2026-07-19',
      steps: 7810,
      stepsTarget: 10000,
      activeMin: 34,
      activeTarget: 45,
      waterMl: 2100,
      waterTargetMl: 2500,
      rhrBpm: 57,
      hrvMs: 64,
      moodScore: 4,
      moodLabel: 'Good',
      note: 'Easy recovery Sunday with calm resting heart rate.',
    },
    sleep: {
      date: '2026-07-19',
      dayLabel: 'Sun, Jul 19',
      weekday: 'Su',
      dayNumber: '19',
      bedtime: '23:12',
      wakeTime: '07:18',
      durationMin: 472,
      targetMin: 480,
      qualityScore: 86,
      qualityLabel: 'Good',
      consistencyPercent: 88,
      stages: [
        { code: 'deep', label: 'Deep', minutes: 88 },
        { code: 'rem', label: 'REM', minutes: 118 },
        { code: 'light', label: 'Light', minutes: 266 },
        { code: 'awake', label: 'Awake', minutes: 14 },
      ],
      note: 'On schedule and nearly hit your 8h sleep goal.',
    },
  },
  {
    date: '2026-07-20',
    weekday: 'Mo',
    dayNumber: '20',
    dayLabel: 'Mon, Jul 20',
    stateTag: 'On track',
    summary: buildSummary('2026-07-20', 1790, 118, 174, 58, 2350, 1.0),
    health: {
      date: '2026-07-20',
      steps: 10180,
      stepsTarget: 10000,
      activeMin: 52,
      activeTarget: 45,
      waterMl: 2350,
      waterTargetMl: 2500,
      rhrBpm: 58,
      hrvMs: 61,
      moodScore: 4,
      moodLabel: 'Good',
      note: 'Hit step goal before dinner.',
    },
    sleep: {
      date: '2026-07-20',
      dayLabel: 'Mon, Jul 20',
      weekday: 'Mo',
      dayNumber: '20',
      bedtime: '23:15',
      wakeTime: '06:58',
      durationMin: 448,
      targetMin: 480,
      qualityScore: 81,
      qualityLabel: 'Good',
      consistencyPercent: 86,
      stages: [
        { code: 'deep', label: 'Deep', minutes: 78 },
        { code: 'rem', label: 'REM', minutes: 108 },
        { code: 'light', label: 'Light', minutes: 262 },
        { code: 'awake', label: 'Awake', minutes: 15 },
      ],
      note: 'Solid start to the week with steady wake time.',
    },
  },
  {
    date: '2026-07-21',
    weekday: 'Tu',
    dayNumber: '21',
    dayLabel: 'Tue, Jul 21',
    stateTag: 'High activity',
    summary: buildSummary('2026-07-21', 1825, 124, 179, 57, 2450, 1.04),
    health: {
      date: '2026-07-21',
      steps: 11240,
      stepsTarget: 10000,
      activeMin: 58,
      activeTarget: 45,
      waterMl: 2450,
      waterTargetMl: 2500,
      rhrBpm: 57,
      hrvMs: 63,
      moodScore: 4,
      moodLabel: 'Energized',
      note: 'Strong training session and nearly full water target.',
    },
    sleep: {
      date: '2026-07-21',
      dayLabel: 'Tue, Jul 21',
      weekday: 'Tu',
      dayNumber: '21',
      bedtime: '23:30',
      wakeTime: '07:02',
      durationMin: 432,
      targetMin: 480,
      qualityScore: 76,
      qualityLabel: 'Fair',
      consistencyPercent: 80,
      stages: [
        { code: 'deep', label: 'Deep', minutes: 70 },
        { code: 'rem', label: 'REM', minutes: 98 },
        { code: 'light', label: 'Light', minutes: 264 },
        { code: 'awake', label: 'Awake', minutes: 20 },
      ],
      note: 'Slightly less deep sleep; stretching before bed can help.',
    },
  },
  {
    date: '2026-07-22',
    weekday: 'We',
    dayNumber: '22',
    dayLabel: 'Today · Jul 22',
    stateTag: 'In progress',
    summary: buildSummary('2026-07-22', 1280, 102, 143, 49, 1850, 0.94),
    health: {
      date: '2026-07-22',
      steps: 9420,
      stepsTarget: 10000,
      activeMin: 48,
      activeTarget: 45,
      waterMl: 1850,
      waterTargetMl: 2500,
      rhrBpm: 58,
      hrvMs: 62,
      moodScore: 4,
      moodLabel: 'Good',
      note: '580 steps left to hit today’s goal. Hydration is on pace.',
    },
    sleep: {
      date: '2026-07-22',
      dayLabel: 'Today · Jul 22',
      weekday: 'We',
      dayNumber: '22',
      bedtime: '23:18',
      wakeTime: '07:00',
      durationMin: 462,
      targetMin: 480,
      qualityScore: 84,
      qualityLabel: 'Good',
      consistencyPercent: 87,
      stages: [
        { code: 'deep', label: 'Deep', minutes: 84 },
        { code: 'rem', label: 'REM', minutes: 112 },
        { code: 'light', label: 'Light', minutes: 266 },
        { code: 'awake', label: 'Awake', minutes: 16 },
      ],
      note: 'Restorative night — wake time matched your 7-day target within 6 minutes.',
    },
  },
]

export function formatDuration(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes))
  const h = Math.floor(safe / 60)
  const m = safe % 60
  return `${h}h ${String(m).padStart(2, '0')}m`
}

export function formatInt(value: number): string {
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 }).format(value)
}

export function computeBmi(weightKg: number, heightCm: number): string {
  const heightM = heightCm / 100
  if (heightM <= 0) return '—'
  return (weightKg / (heightM * heightM)).toFixed(1)
}
