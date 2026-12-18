import { registerPlugin } from '@capacitor/core'
import { isNativePlatform } from './native'

/** Same 12 types as the server's sync endpoint (plan §4.3). */
export const HC_TYPES = [
  'STEPS',
  'DISTANCE',
  'ACTIVE_CALORIES',
  'EXERCISE_SESSION',
  'SLEEP_SESSION',
  'HEART_RATE',
  'RESTING_HEART_RATE',
  'HRV_RMSSD',
  'OXYGEN_SATURATION',
  'RESPIRATORY_RATE',
  'BLOOD_PRESSURE',
  'BODY_TEMPERATURE',
] as const
export type HcType = (typeof HC_TYPES)[number]

/**
 * `available`: Health Connect works. `install_required`: Android 9-13 without the Health Connect app.
 * `update_required`: the app is installed but outdated. `unsupported`: no provider on this device.
 * `not_native`: running in a browser, so there is no Health Connect at all.
 */
export type HcAvailability =
  | 'available'
  | 'install_required'
  | 'update_required'
  | 'unsupported'
  | 'not_native'

export type HcPermissionState = 'GRANTED' | 'DENIED'
export type HcPermissions = Record<HcType, HcPermissionState>

export interface HcStatus {
  availability: HcAvailability
  backgroundReadSupported: boolean
}

/** Upsert object exactly as plan §4.3 sends it; timestamps are UTC, offsets are separate. */
export interface HcUpsert {
  id: string
  lastModified: string
  dataOrigin: string
  start: string
  end: string
  startOffsetSec: number | null
  endOffsetSec: number | null
  value: number | null
  value2: number | null
  subtype: number | null
  location: number | null
  title: string | null
  samples: { t: string; bpm: number }[] | null
  stages: { start: string; end: string; stage: number }[] | null
}

export interface HcChangesPage {
  upserts: HcUpsert[]
  deletions: string[]
  nextToken: string | null
  hasMore: boolean
  tokenExpired: boolean
  /** True when the caller must backfill the window before it commits a token. */
  backfillRequired: boolean
}

export interface HcRangePage {
  upserts: HcUpsert[]
  nextPageToken: string | null
}

export interface HcDailyTotal {
  date: string
  value: number
}

interface HealthConnectNative {
  getStatus(): Promise<HcStatus>
  getPermissions(): Promise<{ permissions: HcPermissions }>
  requestHealthPermissions(options: { types: HcType[] }): Promise<{ permissions: HcPermissions }>
  readChanges(options: { type: HcType; maxItems: number }): Promise<HcChangesPage>
  readRange(options: {
    type: HcType
    fromIso: string
    toIso: string
    pageToken?: string
  }): Promise<HcRangePage>
  readDailyTotals(options: {
    type: HcType
    fromDate: string
    toDate: string
  }): Promise<{ totals: HcDailyTotal[] }>
  commit(options: { type: HcType; token: string }): Promise<void>
  openHealthConnectSettings(): Promise<void>
  openPlayStoreForProvider(): Promise<void>
}

const native = registerPlugin<HealthConnectNative>('HealthConnect')

const DEFAULT_MAX_ITEMS = 500
/** Sync re-sends a fixed trailing window (plan §4.3 / architect rule), not only changed days. */
export const TRAILING_WINDOW_DAYS = 7

function allDenied(): HcPermissions {
  return Object.fromEntries(HC_TYPES.map((t) => [t, 'DENIED'])) as HcPermissions
}

function emptyChanges(): HcChangesPage {
  return {
    upserts: [],
    deletions: [],
    nextToken: null,
    hasMore: false,
    tokenExpired: false,
    backfillRequired: false,
  }
}

/** Web and other non-native shells: no Health Connect, so every read is empty. */
export async function getStatus(): Promise<HcStatus> {
  if (!isNativePlatform()) {
    return { availability: 'not_native', backgroundReadSupported: false }
  }
  return native.getStatus()
}

export async function getPermissions(): Promise<HcPermissions> {
  if (!isNativePlatform()) return allDenied()
  return (await native.getPermissions()).permissions
}

export async function requestPermissions(types: HcType[]): Promise<HcPermissions> {
  if (!isNativePlatform()) return allDenied()
  return (await native.requestHealthPermissions({ types })).permissions
}

/** Reads one page of changes for a type, continuing from the pending token. */
export async function readChanges(
  type: HcType,
  maxItems: number = DEFAULT_MAX_ITEMS,
): Promise<HcChangesPage> {
  if (!isNativePlatform()) return emptyChanges()
  return native.readChanges({ type, maxItems })
}

/**
 * Reads records in a window, one page at a time. Pass the returned nextPageToken back until it is
 * null. The window is the caller's; the plugin never stamps time.
 */
export async function readRange(
  type: HcType,
  fromIso: string,
  toIso: string,
  pageToken?: string,
): Promise<HcRangePage> {
  if (!isNativePlatform()) return { upserts: [], nextPageToken: null }
  return native.readRange({ type, fromIso, toIso, pageToken })
}

/**
 * Daily totals (Health Connect's own aggregate, deduped across origins) for an inclusive date
 * window. Days with no data are omitted, so the server stores a gap, never a zero.
 */
export async function readDailyTotals(
  type: HcType,
  fromDate: string,
  toDate: string,
): Promise<HcDailyTotal[]> {
  if (!isNativePlatform()) return []
  return (await native.readDailyTotals({ type, fromDate, toDate })).totals
}

/** Acknowledges a token after a 2xx upload. Called only by the sync orchestrator. */
export async function commit(type: HcType, token: string): Promise<void> {
  if (!isNativePlatform()) return
  await native.commit({ type, token })
}

export async function openHealthConnectSettings(): Promise<void> {
  if (!isNativePlatform()) return
  await native.openHealthConnectSettings()
}

export async function openPlayStoreForProvider(): Promise<void> {
  if (!isNativePlatform()) return
  await native.openPlayStoreForProvider()
}
