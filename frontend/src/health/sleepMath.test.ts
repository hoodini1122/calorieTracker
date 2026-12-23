import { describe, expect, it } from 'vitest'
import type { V5SleepNight, V5SleepStageInterval } from '../api/client'
import {
  computeGapThresholdMs,
  computeRightAxis,
  findNearestSample,
  formatLocalClock,
  splitSeriesIntoSegments,
  stageAtInstant,
  timeToRatio,
} from './sleepChart'
import {
  computePreviousWeekStageMarkers,
  computeSleepDebt,
  computeSleepSummaryStats,
  formatMinutesHm,
  formatSecondsHm,
  hasUsableStages,
} from './sleepStats'

const FIXTURE_NIGHT: V5SleepNight = {
  sessionIds: [812],
  start: '2026-12-21T22:06:00Z',
  end: '2026-12-22T06:04:00Z',
  startOffsetSec: 3600,
  endOffsetSec: 3600,
  dataOrigin: 'com.example.ring',
  inBedSec: 478 * 60,
  asleepSec: 462 * 60,
  asleepBasis: 'STAGES',
  stageSec: {
    AWAKE: 16 * 60,
    REM: 105 * 60,
    LIGHT: 266 * 60,
    DEEP: 91 * 60,
    ASLEEP_UNSPECIFIED: 0,
    UNKNOWN: 0,
  },
}

describe('sleepStats pure computations', () => {
  it('computes exact fixture summary stats (7h42 asleep, 7h58 in bed, 96.7% eff, 96.25% goal, stage %)', () => {
    const stats = computeSleepSummaryStats(FIXTURE_NIGHT, 480)
    expect(formatSecondsHm(stats.asleepSec)).toBe('7h 42m')
    expect(formatSecondsHm(stats.inBedSec)).toBe('7h 58m')
    expect(stats.goalProgressPct).toBe(96.25)
    expect(stats.goalBarPct).toBe(96.25)
    expect(stats.efficiencyPct).toBe(96.7)
    expect(stats.stagePct).toEqual({
      AWAKE: 3.3,
      REM: 22.0,
      LIGHT: 55.6,
      DEEP: 19.0,
    })
  })

  it('hides efficiency and stage percentages when unknownSec > 5% or asleepBasis === SESSION', () => {
    const partialNight: V5SleepNight = {
      ...FIXTURE_NIGHT,
      stageSec: { ...FIXTURE_NIGHT.stageSec, UNKNOWN: Math.round(FIXTURE_NIGHT.inBedSec * 0.06) },
    }
    expect(hasUsableStages(partialNight)).toBe(false)
    const partialStats = computeSleepSummaryStats(partialNight, 480)
    expect(partialStats.efficiencyPct).toBeNull()
    expect(partialStats.stagePct).toBeNull()

    const sessionOnly: V5SleepNight = { ...FIXTURE_NIGHT, asleepBasis: 'SESSION' }
    expect(hasUsableStages(sessionOnly)).toBe(false)
    expect(computeSleepSummaryStats(sessionOnly, 480).efficiencyPct).toBeNull()
  })

  it('computes 7-night debt subtracting 24 min surplus from 115 min shortfall = 91 min (1h 31m)', () => {
    const dates = ['2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22']
    const mins = [451, 470, 493, 458, 444, 491, 462]
    const hcMap = new Map<string, V5SleepNight | null>()
    dates.forEach((d, i) => {
      hcMap.set(d, { ...FIXTURE_NIGHT, asleepSec: mins[i] * 60, inBedSec: mins[i] * 60 })
    })
    const debt = computeSleepDebt(dates, hcMap, new Map(), 480)
    expect(debt.status).toBe('complete')
    expect(debt.coveredCount).toBe(7)
    expect(debt.totalAsleepMin).toBe(3269)
    expect(debt.totalTargetMin).toBe(3360)
    expect(debt.shortfallMin).toBe(115)
    expect(debt.surplusMin).toBe(24)
    expect(debt.debtMin).toBe(91)
    expect(formatMinutesHm(debt.debtMin!)).toBe('1h 31m')
  })

  it('handles partial (4-6), insufficient (0-3) and clamped surplus-heavy debt windows truthfully', () => {
    const dates = ['d1', 'd2', 'd3', 'd4', 'd5', 'd6', 'd7']
    const insufficient = computeSleepDebt(
      dates,
      new Map([['d1', { ...FIXTURE_NIGHT, asleepSec: 400 * 60 }], ['d2', null]]),
      new Map([['d3', 420]]),
      480,
    )
    expect(insufficient.status).toBe('insufficient')
    expect(insufficient.debtMin).toBeNull()

    const partial = computeSleepDebt(
      dates,
      new Map([
        ['d1', { ...FIXTURE_NIGHT, asleepSec: 520 * 60 }],
        ['d2', { ...FIXTURE_NIGHT, asleepSec: 510 * 60 }],
        ['d3', { ...FIXTURE_NIGHT, asleepSec: 500 * 60 }],
        ['d4', { ...FIXTURE_NIGHT, asleepSec: 490 * 60 }],
      ]),
      new Map(),
      480,
    )
    expect(partial.status).toBe('partial')
    expect(partial.coveredCount).toBe(4)
    expect(partial.debtMin).toBe(0) // clamped at zero
  })

  it('computes previous-week markers using sum(stage)/sum(inBed) across usable nights only', () => {
    const markers = computePreviousWeekStageMarkers([
      { wakeDate: 'd1', night: FIXTURE_NIGHT },
      { wakeDate: 'd2', night: { ...FIXTURE_NIGHT, asleepBasis: 'SESSION' } },
      { wakeDate: 'd3', night: null },
    ])
    expect(markers).toEqual({
      AWAKE: 3.3,
      REM: 22.0,
      LIGHT: 55.6,
      DEEP: 19.0,
    })
    expect(computePreviousWeekStageMarkers([{ wakeDate: 'd1', night: null }])).toBeNull()
  })
})

describe('sleepChart pure helpers', () => {
  it('uses start-inclusive, end-exclusive stage lookup with nightEnd mapped to last stage', () => {
    const stages: V5SleepStageInterval[] = [
      { start: '2026-12-21T22:00:00Z', end: '2026-12-21T23:00:00Z', stage: 'LIGHT' },
      { start: '2026-12-21T23:00:00Z', end: '2026-12-22T00:00:00Z', stage: 'DEEP' },
    ]
    expect(stageAtInstant(stages, Date.parse('2026-12-21T22:00:00Z'))).toBe('LIGHT')
    expect(stageAtInstant(stages, Date.parse('2026-12-21T23:00:00Z'))).toBe('DEEP')
    expect(stageAtInstant(stages, Date.parse('2026-12-22T00:00:00Z'), Date.parse('2026-12-22T00:00:00Z'))).toBe('DEEP')
  })

  it('breaks line segments across gaps > max(15 min, 2.5 * median)', () => {
    const samples = [
      { t: '2026-12-21T22:00:00Z', v: 55 },
      { t: '2026-12-21T22:10:00Z', v: 54 },
      { t: '2026-12-21T22:20:00Z', v: 53 },
      { t: '2026-12-21T23:00:00Z', v: 56 }, // 40 min gap > 25 min threshold
    ]
    const threshold = computeGapThresholdMs(samples)
    expect(threshold).toBe(25 * 60 * 1000)
    const segs = splitSeriesIntoSegments(samples, threshold)
    expect(segs).toHaveLength(2)
    expect(segs[0]).toHaveLength(3)
    expect(segs[1]).toHaveLength(1)
  })

  it('pads constant series by ±1 (±0.5 for temperature)', () => {
    expect(computeRightAxis([{ t: '2026-12-21T22:00:00Z', v: 54 }], 'HEART_RATE')).toEqual({
      min: 53,
      max: 55,
      ticks: [53, 54, 55],
    })
    expect(computeRightAxis([{ t: '2026-12-21T22:00:00Z', v: 36.3 }], 'BODY_TEMPERATURE')).toEqual({
      min: 35.8,
      max: 36.8,
      ticks: [35.8, 36.3, 36.8],
    })
  })

  it('handles DST/offset clock formatting and nearest-sample gap detection', () => {
    expect(formatLocalClock('2026-12-21T22:06:00Z', 3600)).toBe('23:06')
    expect(timeToRatio(Date.parse('2026-12-22T02:00:00Z'), Date.parse('2026-12-21T22:00:00Z'), Date.parse('2026-12-22T06:00:00Z'))).toBe(0.5)
    const res = findNearestSample([{ t: '2026-12-21T22:00:00Z', v: 55 }], Date.parse('2026-12-22T02:00:00Z'), 15 * 60 * 1000)
    expect(res.withinGap).toBe(false)
  })
})
