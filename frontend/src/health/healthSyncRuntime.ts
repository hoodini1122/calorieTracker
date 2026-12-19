import * as hc from '../platform/healthConnect'
import { currentSub } from '../auth/tokenStorage'
import { browserTimeZone, deleteHealthData, postHealthBatch } from '../api/client'
import { IndexedDbPendingStore, migrateIndexedDbToNamespace, type PendingStore } from './pendingStore'
import {
  isPassRunning,
  syncHealthIfDue,
  waitForInFlightPass,
  type PassResult,
  type SyncDeps,
  type SyncStatus,
} from './syncHealth'

/**
 * The runtime around the orchestrator: progress for the UI, a cancel that the orchestrator honours between steps,
 * erase, and the per-user boundary. Nothing here logs; health values, ids and tokens never leave this module except to
 * the API and the facade.
 *
 * Per-user boundary, precisely. A pass is bound to the user whose token it started with. Its store is that user's
 * namespace. The calls that carry user state are guarded at call time: the change-token read (readChanges), the
 * change-token commit (commit), and the upload (postBatch). Each refuses with AccountChanged once the signed-in user is
 * no longer the pass's user, so no batch is sent under another user's token.
 *
 * readRange and readDailyTotals are not guarded and take no user id, on purpose. They are device-wide Health Connect
 * reads: they never touch the per-user token files, and what they return only leaves the device through postBatch,
 * which is guarded. A guard on them would protect nothing.
 *
 * This is application-level separation. It is not a security boundary against script that already runs in the app, or
 * against a rooted device.
 */

export type HealthSyncProgress =
  | { state: 'idle' }
  | { state: 'running'; type?: hc.HcType; detail?: SyncStatus }
  | { state: 'done'; result: PassResult }

let progress: HealthSyncProgress = { state: 'idle' }
const listeners = new Set<(p: HealthSyncProgress) => void>()

function emit(next: HealthSyncProgress) {
  progress = next
  for (const listener of listeners) listener(next)
}

/** Subscribes to progress. The listener is called at once with the current state. */
export function subscribeHealthSync(listener: (p: HealthSyncProgress) => void): () => void {
  listeners.add(listener)
  listener(progress)
  return () => {
    listeners.delete(listener)
  }
}

let controller: AbortController | null = null

/** Cancels the pass that is running, if any. Cancellation takes effect between steps, not in a native read. */
export function cancelHealthSync(): void {
  controller?.abort()
}

/** Raised when the signed-in account is no longer the one a pass or an erase started with. */
export class AccountChanged extends Error {
  constructor() {
    super('the signed-in account changed during health sync')
    this.name = 'AccountChanged'
  }
}

/** The store for one user. Built per pass, so a pass only ever reads and writes the namespace it started in. */
export function storeFor(sub: string): PendingStore {
  return new IndexedDbPendingStore(sub)
}

/**
 * Wraps a call so it only runs while `sub` is still the signed-in user. The check is made at call time, so an account
 * switch between two steps of one pass stops the pass before its next upload.
 */
export function guardFor<A extends unknown[], R>(sub: string, call: (...args: A) => R): (...args: A) => R {
  return (...args: A) => {
    if (currentSub() !== sub) throw new AccountChanged()
    return call(...args)
  }
}

/**
 * The one-time migration of pre-namespace state. It runs in its own IndexedDB transaction, and IndexedDB orders later
 * transactions after it, so the first pass for a user cannot read the legacy keys. Run per signed-in user; the marker
 * makes every run after the first a no-op.
 */
let migration: Promise<void> | null = null
export function ensureMigrated(sub: string): Promise<void> {
  if (!migration) {
    migration = migrateIndexedDbToNamespace(sub)
    migration.catch(() => {
      migration = null
    })
  }
  return migration
}

/** The production wiring of SyncDeps for one signed-in user: the facade, the API client, the device clock and zone. */
export function productionSyncDeps(sub: string, signal?: AbortSignal, onStatus?: SyncDeps['onStatus']): SyncDeps {
  return {
    now: () => Date.now(),
    newId: () => crypto.randomUUID(),
    zone: browserTimeZone,
    getStatus: hc.getStatus,
    getPermissions: hc.getPermissions,
    readChanges: guardFor(sub, (type, fromToken) => hc.readChanges(type, sub, fromToken)),
    readRange: ({ type, fromIso, toIso, pageToken }) => hc.readRange(type, fromIso, toIso, pageToken),
    readDailyTotals: (type, fromDate, toDate) => hc.readDailyTotals(type, fromDate, toDate),
    commit: guardFor(sub, (type, token) => hc.commit(type, token, sub)),
    postBatch: guardFor(sub, postHealthBatch),
    store: storeFor(sub),
    signal,
    onStatus,
  }
}

/**
 * Runs a pass if one is due (at most every 15 minutes), or now when forced. A forced request while a pass is running
 * joins that pass: the UI shows its progress, and nothing spins. Returns null when throttled, when erasing, or when no
 * user is signed in (nothing is read or uploaded without a user).
 */
export function requestHealthSync(opts: { force?: boolean } = {}): Promise<PassResult> | null {
  if (erasing) return null
  const sub = currentSub()
  if (!sub) return null
  void ensureMigrated(sub)
  if (isPassRunning()) {
    return syncHealthIfDue(productionSyncDeps(sub), opts)
  }
  controller = new AbortController()
  const deps = productionSyncDeps(sub, controller.signal, (type, detail) => emit({ state: 'running', type, detail }))
  const pass = syncHealthIfDue(deps, opts)
  if (pass === null) return null
  emit({ state: 'running' })
  void pass.then(
    (result) => emit({ state: 'done', result }),
    () => emit({ state: 'done', result: { availability: null, runtime: 'ok', types: {} } }),
  )
  return pass
}

/** Asks the device for every type. Resolves the per-type grants, so a denied type stays DENIED. */
export async function connectHealthPermissions(): Promise<hc.HcPermissions> {
  return hc.requestPermissions([...hc.HC_TYPES])
}

/** True while an erase or a reset runs: no new pass starts, and that operation owns the owed state. */
let erasing = false

/**
 * Stops the running pass before sign-out, and waits until it has settled. Sign-out then clears the tokens. The user's
 * namespace is kept, so signing back in resumes their owed state and erase floor.
 */
export async function stopHealthSyncForSignOut(): Promise<void> {
  cancelHealthSync()
  await waitForInFlightPass()
}

/**
 * Erases the signed-in user's health data. The fence comes first: an in-flight pass is aborted and the erase waits
 * until it has settled, so no owed batch is written after the clear. Then the server is asked; if that fails, nothing
 * local is forgotten and nothing is recorded. On success the erase time is recorded for this user (the trailing window
 * then skips dates up to it) and this user's owed batches and last-success times are cleared. No other user's state
 * is read or written. Nothing here starts a sync or re-imports records.
 */
export async function eraseHealthData(): Promise<void> {
  const sub = currentSub()
  if (!sub) throw new AccountChanged()
  erasing = true
  try {
    cancelHealthSync()
    await waitForInFlightPass()
    await deleteHealthData()
    const store = storeFor(sub)
    await store.setErasedAt(Date.now())
    for (const type of hc.HC_TYPES) {
      await store.clear(type)
      await store.clearLastSuccess(type)
      await store.saveUploaded(type, {})
      await store.saveDeferred(type, [])
    }
  } finally {
    erasing = false
  }
}

/**
 * The local half of account deletion, and the only reset path. It stops a running pass and waits for it to settle,
 * then clears this user's namespace and native change tokens, then revokes the app's Health Connect permissions. Other
 * users' state is not touched. Health Connect may keep showing the permissions until the app restarts, so the screen
 * that calls this must say so.
 */
export async function resetLocalHealthState(sub: string): Promise<void> {
  erasing = true
  try {
    cancelHealthSync()
    await waitForInFlightPass()
    await storeFor(sub).clearNamespace()
    await hc.clearChangeTokens(sub)
    await hc.revokeAllPermissions()
  } finally {
    erasing = false
  }
}
