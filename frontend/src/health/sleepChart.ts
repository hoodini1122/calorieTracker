import type {
  V5MovementPoint,
  V5SleepStageCode,
  V5SleepStageInterval,
  V5VitalMetricId,
  V5VitalSample,
} from '../api/client'

export const VITAL_ORDER: V5VitalMetricId[] = [
  'HEART_RATE',
  'OXYGEN_SATURATION',
  'HRV_RMSSD',
  'RESPIRATORY_RATE',
  'BODY_TEMPERATURE',
]

export interface VitalMeta {
  id: V5VitalMetricId
  slug: string
  tileLabel: string
  fullName: string
  unit: string
  shortUnit: string
  overlayVar: string
  vitalVar: string
  decimals: number
  constantPad: number
}

export const VITAL_META: Record<V5VitalMetricId, VitalMeta> = {
  HEART_RATE: {
    id: 'HEART_RATE',
    slug: 'heart-rate',
    tileLabel: 'Heart',
    fullName: 'Heart rate',
    unit: 'bpm',
    shortUnit: 'bpm',
    overlayVar: 'var(--v5-overlay-heart-rate)',
    vitalVar: 'var(--v5-vital-heart-rate)',
    decimals: 0,
    constantPad: 1,
  },
  OXYGEN_SATURATION: {
    id: 'OXYGEN_SATURATION',
    slug: 'spo2',
    tileLabel: 'SpO₂',
    fullName: 'Blood oxygen',
    unit: '%',
    shortUnit: '%',
    overlayVar: 'var(--v5-overlay-spo2)',
    vitalVar: 'var(--v5-vital-spo2)',
    decimals: 0,
    constantPad: 1,
  },
  HRV_RMSSD: {
    id: 'HRV_RMSSD',
    slug: 'hrv',
    tileLabel: 'HRV',
    fullName: 'Heart rate variability',
    unit: 'ms',
    shortUnit: 'ms',
    overlayVar: 'var(--v5-overlay-hrv)',
    vitalVar: 'var(--v5-vital-hrv)',
    decimals: 0,
    constantPad: 1,
  },
  RESPIRATORY_RATE: {
    id: 'RESPIRATORY_RATE',
    slug: 'respiratory-rate',
    tileLabel: 'Resp.',
    fullName: 'Respiratory rate',
    unit: 'breaths/min',
    shortUnit: 'br/min',
    overlayVar: 'var(--v5-overlay-respiratory-rate)',
    vitalVar: 'var(--v5-vital-respiratory-rate)',
    decimals: 1,
    constantPad: 1,
  },
  BODY_TEMPERATURE: {
    id: 'BODY_TEMPERATURE',
    slug: 'temperature',
    tileLabel: 'Temp.',
    fullName: 'Temperature',
    unit: '°C',
    shortUnit: '°C',
    overlayVar: 'var(--v5-overlay-temperature)',
    vitalVar: 'var(--v5-vital-temperature)',
    decimals: 1,
    constantPad: 0.5,
  },
}

export function resolveVitalFromSlug(slug: string | undefined): V5VitalMetricId | null {
  if (!slug) return null
  const normalized = slug.toLowerCase()
  for (const id of VITAL_ORDER) {
    const meta = VITAL_META[id]
    if (meta.slug === normalized || id.toLowerCase() === normalized) return id
  }
  if (normalized === 'heartrate') return 'HEART_RATE'
  if (normalized === 'respiratoryrate') return 'RESPIRATORY_RATE'
  if (normalized === 'temp') return 'BODY_TEMPERATURE'
  return null
}

export function formatVitalValue(metric: V5VitalMetricId, value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return '—'
  const decimals = VITAL_META[metric].decimals
  return decimals === 0 ? String(Math.round(value)) : value.toFixed(decimals)
}

export function stageDisplayLabel(stage: V5SleepStageCode): string {
  switch (stage) {
    case 'AWAKE':
      return 'Awake'
    case 'REM':
      return 'REM'
    case 'LIGHT':
      return 'Light'
    case 'DEEP':
      return 'Deep'
    case 'ASLEEP_UNSPECIFIED':
      return 'Asleep'
    case 'UNKNOWN':
    default:
      return 'Unknown'
  }
}

/**
 * Shared time domain mapping: x(t) = (t - start) / (end - start) clamped to [0, 1].
 * Never positions by array index.
 */
export function timeToRatio(instantMs: number, startMs: number, endMs: number): number {
  const span = endMs - startMs
  if (!Number.isFinite(span) || span <= 0) return 0
  return Math.max(0, Math.min(1, (instantMs - startMs) / span))
}

/**
 * Stage lookup per v5-architecture §4:
 * Start-inclusive, end-exclusive [start, end), with t === nightEnd belonging to the last stage.
 */
export function stageAtInstant(
  stages: V5SleepStageInterval[],
  instantMs: number,
  nightEndMs?: number,
): V5SleepStageCode | null {
  if (stages.length === 0) return null
  for (const seg of stages) {
    const s = Date.parse(seg.start)
    const e = Date.parse(seg.end)
    if (instantMs >= s && instantMs < e) {
      return seg.stage
    }
  }
  const last = stages[stages.length - 1]
  const lastEnd = nightEndMs ?? Date.parse(last.end)
  if (instantMs === lastEnd) {
    return last.stage
  }
  return null
}

/**
 * Format UTC instant as local HH:MM using the record's explicit UTC offset in seconds
 * so clock transitions never stretch or repeat displayed hours.
 */
export function formatLocalClock(instantIso: string, offsetSec?: number | null): string {
  const ms = Date.parse(instantIso)
  if (!Number.isFinite(ms)) return '--:--'
  if (offsetSec != null && Number.isFinite(offsetSec)) {
    const shifted = new Date(ms + offsetSec * 1000)
    const hh = String(shifted.getUTCHours()).padStart(2, '0')
    const mm = String(shifted.getUTCMinutes()).padStart(2, '0')
    return `${hh}:${mm}`
  }
  const dt = new Date(ms)
  const hh = String(dt.getHours()).padStart(2, '0')
  const mm = String(dt.getMinutes()).padStart(2, '0')
  return `${hh}:${mm}`
}

function median(values: number[]): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid]
}

/**
 * Gap breaking threshold per v5-architecture §4:
 * max(15 min, 2.5 × median interval of the series).
 */
export function computeGapThresholdMs(samples: V5VitalSample[]): number {
  const MIN_GAP_MS = 15 * 60 * 1000
  if (samples.length < 2) return MIN_GAP_MS
  const times = samples.map((s) => Date.parse(s.t)).filter(Number.isFinite).sort((a, b) => a - b)
  const diffs: number[] = []
  for (let i = 1; i < times.length; i += 1) {
    const diff = times[i] - times[i - 1]
    if (diff > 0) diffs.push(diff)
  }
  if (diffs.length === 0) return MIN_GAP_MS
  return Math.max(MIN_GAP_MS, 2.5 * median(diffs))
}

/**
 * Split samples into contiguous line segments separated by gaps larger than gapThresholdMs.
 */
export function splitSeriesIntoSegments(
  samples: V5VitalSample[],
  gapThresholdMs?: number,
): V5VitalSample[][] {
  if (samples.length === 0) return []
  const sorted = [...samples].sort((a, b) => Date.parse(a.t) - Date.parse(b.t))
  const threshold = gapThresholdMs ?? computeGapThresholdMs(sorted)
  const segments: V5VitalSample[][] = [[sorted[0]]]
  for (let i = 1; i < sorted.length; i += 1) {
    const prevMs = Date.parse(sorted[i - 1].t)
    const currMs = Date.parse(sorted[i].t)
    if (currMs - prevMs > threshold) {
      segments.push([sorted[i]])
    } else {
      segments[segments.length - 1].push(sorted[i])
    }
  }
  return segments
}

export interface RightAxisScale {
  min: number
  max: number
  ticks: number[]
}

function niceStep(range: number, targetTicks = 3): number {
  if (!Number.isFinite(range) || range <= 0) return 1
  const rough = range / targetTicks
  const mag = Math.pow(10, Math.floor(Math.log10(rough)))
  const norm = rough / mag
  if (norm <= 1) return mag
  if (norm <= 2) return 2 * mag
  if (norm <= 5) return 5 * mag
  return 10 * mag
}

/**
 * Right axis scale per v5-architecture §4:
 * Pad series min/max by 10% and round out to a readable step.
 * Constant series gets value ± 1 (± 0.5 for BODY_TEMPERATURE).
 */
export function computeRightAxis(
  samples: V5VitalSample[],
  metric: V5VitalMetricId,
): RightAxisScale {
  if (samples.length === 0) return { min: 0, max: 1, ticks: [0, 1] }
  const vals = samples.map((s) => s.v).filter(Number.isFinite)
  const rawMin = Math.min(...vals)
  const rawMax = Math.max(...vals)

  if (rawMax === rawMin) {
    const pad = VITAL_META[metric].constantPad
    const min = Math.round((rawMin - pad) * 10) / 10
    const max = Math.round((rawMax + pad) * 10) / 10
    return { min, max, ticks: [min, Math.round(rawMin * 10) / 10, max] }
  }

  const span = rawMax - rawMin
  if (metric === 'HEART_RATE' && rawMin >= 48 && rawMax <= 60) {
    return { min: 48, max: 60, ticks: [48, 52, 56, 60] }
  }
  const paddedMin = rawMin - span * 0.1
  const paddedMax = rawMax + span * 0.1
  const step = niceStep(paddedMax - paddedMin, 3)
  const min = Math.floor(paddedMin / step) * step
  const max = Math.ceil(paddedMax / step) * step
  const ticks: number[] = []
  for (let v = min; v <= max + step * 0.01; v += step) {
    ticks.push(Math.round(v * 10) / 10)
  }
  return { min, max, ticks }
}

export function findNearestSample(
  samples: V5VitalSample[],
  targetMs: number,
  gapThresholdMs?: number,
): { sample: V5VitalSample | null; withinGap: boolean } {
  if (samples.length === 0) return { sample: null, withinGap: false }
  const threshold = gapThresholdMs ?? computeGapThresholdMs(samples)
  let best: V5VitalSample = samples[0]
  let bestDist = Math.abs(Date.parse(best.t) - targetMs)
  for (let i = 1; i < samples.length; i += 1) {
    const dist = Math.abs(Date.parse(samples[i].t) - targetMs)
    if (dist < bestDist) {
      best = samples[i]
      bestDist = dist
    }
  }
  return { sample: best, withinGap: bestDist <= threshold }
}

export interface NormalizedMovementBar {
  startRatio: number
  endRatio: number
  heightRatio: number
  rawValue: number
}

export function normalizeMovementBars(
  points: V5MovementPoint[],
  startMs: number,
  endMs: number,
): NormalizedMovementBar[] {
  if (points.length === 0) return []
  const maxV = Math.max(...points.map((p) => p.v), 0)
  if (maxV <= 0) return []
  return points.map((p) => ({
    startRatio: timeToRatio(Date.parse(p.start), startMs, endMs),
    endRatio: timeToRatio(Date.parse(p.end), startMs, endMs),
    heightRatio: Math.max(0.04, Math.min(1, p.v / maxV)),
    rawValue: p.v,
  }))
}
