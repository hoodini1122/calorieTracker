import { describe, expect, it } from 'vitest'
import {
  coverageBand,
  estimatedWorkoutMinutes,
  mondayOfWeek,
  sessionVolumeKg,
  setVolumeKg,
} from './volume'

describe('training volume & schedule math', () => {
  it('computes TOTAL, PER_HAND (both dumbbells) and BODYWEIGHT volume accurately', () => {
    expect(setVolumeKg(60, 8, 'TOTAL')).toBe(480)
    expect(setVolumeKg(18, 10, 'PER_HAND')).toBe(360)
    expect(setVolumeKg(0, 12, 'BODYWEIGHT')).toBe(0)
    expect(setVolumeKg(10, 8, 'BODYWEIGHT')).toBe(80)
  })

  it('reproduces fixture workout volume = 4,512 kg (incl. bench subtotal 1,440 kg)', () => {
    const vol = sessionVolumeKg([
      {
        id: 'e1',
        exerciseId: 'bench-press',
        loadMode: 'TOTAL',
        primaryGroup: 'CHEST',
        plannedSets: 3,
        plannedReps: 8,
        restSec: 90,
        sets: [
          { id: 's1', kg: 60, reps: 8, completedAt: '2026-12-22T08:01:00Z' },
          { id: 's2', kg: 60, reps: 8, completedAt: '2026-12-22T08:03:00Z' },
          { id: 's3', kg: 60, reps: 8, completedAt: '2026-12-22T08:05:00Z' },
        ],
      },
      {
        id: 'e2',
        exerciseId: 'incline-dumbbell-press',
        loadMode: 'PER_HAND',
        primaryGroup: 'CHEST',
        plannedSets: 3,
        plannedReps: 10,
        restSec: 90,
        sets: [
          { id: 's4', kg: 18, reps: 10, completedAt: '2026-12-22T08:10:00Z' },
          { id: 's5', kg: 18, reps: 10, completedAt: '2026-12-22T08:12:00Z' },
          { id: 's6', kg: 18, reps: 10, completedAt: '2026-12-22T08:14:00Z' },
        ],
      },
      {
        id: 'e3',
        exerciseId: 'shoulder-press',
        loadMode: 'PER_HAND',
        primaryGroup: 'SHOULDERS',
        plannedSets: 3,
        plannedReps: 10,
        restSec: 90,
        sets: [
          { id: 's7', kg: 14, reps: 10, completedAt: '2026-12-22T08:18:00Z' },
          { id: 's8', kg: 14, reps: 10, completedAt: '2026-12-22T08:20:00Z' },
          { id: 's9', kg: 14, reps: 10, completedAt: '2026-12-22T08:22:00Z' },
        ],
      },
      {
        id: 'e4',
        exerciseId: 'lateral-raise',
        loadMode: 'PER_HAND',
        primaryGroup: 'SHOULDERS',
        plannedSets: 3,
        plannedReps: 12,
        restSec: 60,
        sets: [
          { id: 's10', kg: 6, reps: 12, completedAt: '2026-12-22T08:26:00Z' },
          { id: 's11', kg: 6, reps: 12, completedAt: '2026-12-22T08:28:00Z' },
          { id: 's12', kg: 6, reps: 12, completedAt: '2026-12-22T08:30:00Z' },
        ],
      },
      {
        id: 'e5',
        exerciseId: 'triceps-pushdown',
        loadMode: 'TOTAL',
        primaryGroup: 'TRICEPS',
        plannedSets: 3,
        plannedReps: 12,
        restSec: 60,
        sets: [
          { id: 's13', kg: 20, reps: 12, completedAt: '2026-12-22T08:34:00Z' },
          { id: 's14', kg: 20, reps: 12, completedAt: '2026-12-22T08:36:00Z' },
          { id: 's15', kg: 20, reps: 12, completedAt: '2026-12-22T08:38:00Z' },
        ],
      },
    ])
    expect(vol).toBe(4512)
  })

  it('estimates Push day = 45 min, finds Monday of week and assigns coverage bands', () => {
    expect(
      estimatedWorkoutMinutes([
        { sets: 3, restSec: 90 },
        { sets: 3, restSec: 90 },
        { sets: 3, restSec: 90 },
        { sets: 3, restSec: 60 },
        { sets: 3, restSec: 60 },
      ]),
    ).toBe(45)
    expect(mondayOfWeek('2026-12-22')).toBe('2026-12-21') // Tue -> Mon
    expect(mondayOfWeek('2026-12-27')).toBe('2026-12-21') // Sun -> Mon
    expect(coverageBand(0)).toBe(0)
    expect(coverageBand(3)).toBe(1)
    expect(coverageBand(6)).toBe(2)
    expect(coverageBand(12)).toBe(3)
  })
})
