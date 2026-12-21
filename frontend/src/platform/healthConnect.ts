import { registerPlugin } from '@capacitor/core'
import availabilityContract from './healthAvailability.contract.json'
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
 * The availability contract, one source of truth on this side. It is four native states plus
 * `not_native`, and the native side must use the same strings (Availability.kt, pinned by
 * HealthMappingTest and healthConnect.test.ts):
 * - `available`: Health Connect works (built in on Android 14+, or the app on Android 9-13).
 * - `install_required`: Android 9-13 without the Health Connect app. The user must install it.
 * - `update_required`: the app is installed but outdated. The user must update it.
 * - `unsupported`: no Health Connect provider on this device at all.
 * - `not_native`: running in a browser, so there is no Health Connect.
 * Install and update are different user actions, so they stay separate states.
 */
export type HcAvailability =
  | "available"
  | "install_required"
  | "update_required"
  | "unsupported"
  | "not_native"

/** The same strings, as data: Kotlin tests read healthAvailability.contract.json directly. */
export const HC_AVAILABILITY: readonly HcAvailability[] =
  availabilityContract as readonly HcAvailability[]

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

/**
 * One bounded page of a window read. Call again with nextPageToken until done is true. Each call is
 * one Health Connect page, so a single call never returns an unbounded payload.
 */
export interface HcRangePage {
  records: HcUpsert[]
  nextPageToken: string | null
  done: boolean
}

/** One entry per date in the window. value null means no data for that day, not zero. */
export interface HcDailyTotal {
  date: string
  value: number | null
}

interface HealthConnectNative {
  getStatus(): Promise<HcStatus>
  getPermissions(): Promise<{ permissions: HcPermissions }>
  requestHealthPermissions(options: { types: HcType[] }): Promise<{ permissions: HcPermissions }>
  readChanges(options: { type: HcType; fromToken?: string; sub: string }): Promise<HcChangesPage>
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
  commit(options: { type: HcType; token: string; sub: string }): Promise<void>
  clearChangeTokens(options: { sub: string }): Promise<void>
  revokeAllPermissions(): Promise<void>
  openHealthConnectSettings(): Promise<void>
  openPlayStoreForProvider(): Promise<void>
}

const native = registerPlugin<HealthConnectNative>('HealthConnect')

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

/**
 * One page of incremental changes. Pass fromToken (the committed token, or the previous page's
 * nextToken within the same sync); omit it to start from the committed token. The plugin never
 * commits: commit nextToken only after the batch it came with was accepted (2xx). When
 * backfillRequired is true, run backfillWindow() with the returned token before using changes.
 */
export async function readChanges(type: HcType, sub: string, fromToken?: string): Promise<HcChangesPage> {
  if (!isNativePlatform()) return emptyChanges()
  // The native change token is kept per user: the plugin reads only this user's cursor.
  return native.readChanges({ type, fromToken, sub })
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
  if (!isNativePlatform()) return { records: [], nextPageToken: null, done: true }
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
export async function commit(type: HcType, token: string, sub: string): Promise<void> {
  if (!isNativePlatform()) return
  await native.commit({ type, token, sub })
}

/**
 * Forgets every committed change token of one user, on this device. Other users' tokens are untouched. Used when
 * the user's local state is reset (sign-out is not a reset: the namespace stays for a later sign-in).
 */
export async function clearChangeTokens(sub: string): Promise<void> {
  if (!isNativePlatform()) return
  await native.clearChangeTokens({ sub })
}

/**
 * Revokes every Health Connect permission this app holds. Health Connect applies it fully only after the app restarts,
 * so the screen that calls this must say so. Nothing in Health Connect's own data is changed.
 */
export async function revokeAllPermissions(): Promise<void> {
  if (!isNativePlatform()) return
  await native.revokeAllPermissions()
}

export async function openHealthConnectSettings(): Promise<void> {
  if (!isNativePlatform()) return
  await native.openHealthConnectSettings()
}

export async function openPlayStoreForProvider(): Promise<void> {
  if (!isNativePlatform()) return
  await native.openPlayStoreForProvider()
}
