import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { HcDailyTotal } from './healthConnect'

const nativeMock = {
  getStatus: vi.fn(),
  getPermissions: vi.fn(),
  requestHealthPermissions: vi.fn(),
  readChanges: vi.fn(),
  readRange: vi.fn(),
  readDailyTotals: vi.fn(),
  commit: vi.fn(),
  clearChangeTokens: vi.fn(),
  openHealthConnectSettings: vi.fn(),
  openPlayStoreForProvider: vi.fn(),
}

vi.mock('@capacitor/core', () => ({
  registerPlugin: () => nativeMock,
}))

describe('healthConnect facade', () => {
  it('pins the availability contract strings the native side must also use', async () => {
    const { HC_AVAILABILITY } = await import('./healthConnect')
    expect([...HC_AVAILABILITY]).toEqual([
      'available',
      'install_required',
      'update_required',
      'unsupported',
      'not_native',
    ])
  })

  beforeEach(() => {
    vi.resetModules()
    Object.values(nativeMock).forEach((fn) => fn.mockReset())
  })

  describe('on web (no native shell)', () => {
    beforeEach(() => {
      vi.doMock('./native', () => ({ isNativePlatform: () => false, nativePlatform: () => 'web' }))
    })

    it('getStatus resolves not_native without calling the plugin', async () => {
      const hc = await import('./healthConnect')
      await expect(hc.getStatus()).resolves.toEqual({
        availability: 'not_native',
        backgroundReadSupported: false,
      })
      expect(nativeMock.getStatus).not.toHaveBeenCalled()
    })

    it('readChanges resolves an empty page with no token', async () => {
      const hc = await import('./healthConnect')
      await expect(hc.readChanges('STEPS', 'user-1')).resolves.toEqual({
        upserts: [],
        deletions: [],
        nextToken: null,
        hasMore: false,
        tokenExpired: false,
        backfillRequired: false,
      })
      expect(nativeMock.readChanges).not.toHaveBeenCalled()
    })

    it('readRange and readDailyTotals resolve empty', async () => {
      const hc = await import('./healthConnect')
      await expect(hc.readRange('HEART_RATE', 'a', 'b')).resolves.toEqual({
        records: [],
        nextPageToken: null,
        done: true,
      })
      await expect(hc.readDailyTotals('STEPS', '2026-12-01', '2026-12-07')).resolves.toEqual([])
    })

    it('reports every type as DENIED for permissions, and asks nobody', async () => {
      const hc = await import('./healthConnect')
      const granted = await hc.requestPermissions(['STEPS'])
      expect(Object.keys(granted)).toHaveLength(12)
      expect(Object.values(granted).every((s) => s === 'DENIED')).toBe(true)
      expect(nativeMock.requestHealthPermissions).not.toHaveBeenCalled()
    })

    it('commit and settings openers do nothing', async () => {
      const hc = await import('./healthConnect')
      await expect(hc.commit('STEPS', 'tok', 'user-1')).resolves.toBeUndefined()
      await hc.openHealthConnectSettings()
      await hc.openPlayStoreForProvider()
      expect(nativeMock.commit).not.toHaveBeenCalled()
      expect(nativeMock.openHealthConnectSettings).not.toHaveBeenCalled()
      expect(nativeMock.openPlayStoreForProvider).not.toHaveBeenCalled()
    })
  })

  describe('on native Android', () => {
    beforeEach(() => {
      vi.doMock('./native', () => ({ isNativePlatform: () => true, nativePlatform: () => 'android' }))
    })

    it.each([
      ['available'],
      ['install_required'],
      ['update_required'],
      ['unsupported'],
    ] as const)('passes the %s availability state through unchanged', async (availability) => {
      nativeMock.getStatus.mockResolvedValue({ availability, backgroundReadSupported: false })
      const hc = await import('./healthConnect')
      await expect(hc.getStatus()).resolves.toEqual({ availability, backgroundReadSupported: false })
    })

    it('returns the per-type permission map from the plugin', async () => {
      const permissions = Object.fromEntries(
        ['STEPS', 'DISTANCE', 'ACTIVE_CALORIES', 'EXERCISE_SESSION', 'SLEEP_SESSION', 'HEART_RATE',
          'RESTING_HEART_RATE', 'HRV_RMSSD', 'OXYGEN_SATURATION', 'RESPIRATORY_RATE',
          'BLOOD_PRESSURE', 'BODY_TEMPERATURE'].map((t) => [t, t === 'STEPS' ? 'GRANTED' : 'DENIED']),
      )
      nativeMock.requestHealthPermissions.mockResolvedValue({ permissions })
      const hc = await import('./healthConnect')
      const result = await hc.requestPermissions(['STEPS', 'HEART_RATE'])
      expect(result.STEPS).toBe('GRANTED')
      expect(result.HEART_RATE).toBe('DENIED')
      expect(nativeMock.requestHealthPermissions).toHaveBeenCalledWith({ types: ['STEPS', 'HEART_RATE'] })
    })

    it('readChanges passes the caller cursor through, and omits it when absent', async () => {
      nativeMock.readChanges.mockResolvedValue({
        upserts: [],
        deletions: [],
        nextToken: 'next',
        hasMore: false,
        tokenExpired: false,
        backfillRequired: false,
      })
      const hc = await import('./healthConnect')
      await hc.readChanges('SLEEP_SESSION', 'user-1', 'cursor-1')
      expect(nativeMock.readChanges).toHaveBeenLastCalledWith({ type: 'SLEEP_SESSION', fromToken: 'cursor-1', sub: 'user-1' })
      await hc.readChanges('SLEEP_SESSION', 'user-1')
      expect(nativeMock.readChanges).toHaveBeenLastCalledWith({ type: 'SLEEP_SESSION', fromToken: undefined, sub: 'user-1' })
    })

    it('every token call names the user, and clearing one user sends only that user id', async () => {
      const hc = await import('./healthConnect')
      await hc.commit('STEPS', 'tok', 'user-2')
      expect(nativeMock.commit).toHaveBeenLastCalledWith({ type: 'STEPS', token: 'tok', sub: 'user-2' })
      await hc.clearChangeTokens('user-2')
      expect(nativeMock.clearChangeTokens).toHaveBeenLastCalledWith({ sub: 'user-2' })
    })
  })
})

describe('daily totals contract', () => {
  it('a day with no data is null, and zero is a real zero', () => {
    const noData: HcDailyTotal = { date: '2026-12-16', value: null }
    const zero: HcDailyTotal = { date: '2026-12-15', value: 0 }
    expect(noData.value).toBeNull()
    expect(zero.value).toBe(0)
  })
})
