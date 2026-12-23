import * as hc from '../platform/healthConnect'
import { currentSub } from '../auth/tokenStorage'
import { browserTimeZone, deleteHealthData, postHealthBatch } from '../api/client'
import { setRevokedByDeletion } from './healthView'
import { clearStoredWorkoutForUser } from '../training/workoutStore'
import {
  IndexedDbPendingStore,
  clearPendingLocalReset,
  getPendingLocalReset,
  getRevokedByDeletionFlag,
  setRevokedByDeletionFlag,
  migrateIndexedDbToNamespace,
  type PendingStore,
} from './pendingStore'
import { BUSY, CANCELLED, UNSUPPORTED, withTypeLock, type LockOptions } from '../platform/healthSyncLock'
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
 * Runs a pass if one is due (at most every 30 seconds), or now when forced. A forced request while a pass is running
 * joins that pass: the UI shows its progress, and nothing spins. Returns null when throttled, when erasing, or when no
 * user is signed in (nothing is read or uploaded without a user).
 */
export function requestHealthSync(opts: { force?: boolean } = {}): Promise<PassResult> | null {
  if (erasing) return null
  // No pass unless the pending reset has finished. An idle gate starts it; a running or failed one stays closed.
  if (recoveryStatus === 'idle') void startPendingLocalResetRecovery()
  if (recoveryStatus !== 'finished') return null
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
  const permissions = await hc.requestPermissions([...hc.HC_TYPES])
  // Any grant ends the deletion-driven state: the explanation is no longer true for this device.
  if (Object.values(permissions).includes('GRANTED')) {
    setRevokedByDeletion(false)
    await setRevokedByDeletionFlag(false).catch(() => undefined)
  }
  return permissions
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
    // The local clears sit inside every type's lock, so no upload in another context can race them.
    const outcome = await withEveryTypeLock(async () => {
      const store = storeFor(sub)
      await store.setErasedAt(Date.now())
      for (const type of hc.HC_TYPES) {
        await store.clear(type)
        await store.clearLastSuccess(type)
        await store.saveUploaded(type, {})
        await store.saveDeferred(type, [])
      }
      return true
    })
    if (outcome !== true) throw new LocalResetIncomplete(String(outcome))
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
    // Fenced across contexts, through the revoke. Every type's lock is held from the clear to the end of the revoke, so
    // a pass in another tab or WebView that is waiting for a type cannot acquire it, read, backfill or upload until the
    // device is settled. The revoke is inside the fence because it is part of the reset, not a step after it.
    const outcome = await withEveryTypeLock(async () => {
      await storeFor(sub).clearNamespace()
      await hc.clearChangeTokens(sub)
      await hc.revokeAllPermissions()
      return true
    }, { timeoutMs: RESET_LOCK_TIMEOUT_MS })
    if (outcome !== true) throw new LocalResetIncomplete(String(outcome))
    // The revoke happened: the screens now owe the user the explanation until someone grants access again.
    setRevokedByDeletion(true)
    await setRevokedByDeletionFlag(true)
  } finally {
    erasing = false
  }
}

/** Raised when a reset or erase could not take every type's lock in time. The local state is not fully cleared. */
export class LocalResetIncomplete extends Error {
  readonly reason: string
  constructor(reason: string) {
    super(`local health reset did not complete: ${reason}`)
    this.name = 'LocalResetIncomplete'
    this.reason = reason
  }
}

/**
 * Per-type locks, held together, in the fixed order of hc.HC_TYPES. A pass takes one type's lock at a time, so taking
 * them in a fixed order cannot deadlock with it. Returns the task's result, or the outcome of the first lock that could
 * not be taken (busy, cancelled, or runtime_unsupported), in which case the task did not run.
 */
export async function withEveryTypeLock<T>(
  task: () => Promise<T>,
  opts: LockOptions = {},
): Promise<T | typeof BUSY | typeof CANCELLED | typeof UNSUPPORTED> {
  const types = [...hc.HC_TYPES]
  const hold = (index: number): Promise<T | typeof BUSY | typeof CANCELLED | typeof UNSUPPORTED> =>
    index === types.length
      ? task()
      : withTypeLock(types[index], () => hold(index + 1), opts)
  return hold(0)
}

/** The reset waits for passes that hold a type's lock. Each type's wait is bounded; past it the reset reports busy. */
export const RESET_LOCK_TIMEOUT_MS = 120_000

/**
 * Finishes a local reset that did not complete: the marker written before the reset is still there, so the reset is
 * run again. Called when the app opens. It needs only the user's id, not a token, so it runs after sign-out and after
 * the browser was closed. The marker is removed only when the reset completes.
 */
export type PendingResetRecovery = 'none' | 'intent' | 'done' | 'failed'

/**
 * Settles a pending reset from the durable marker. Only an `accepted` marker (the server said 202) runs the reset and
 * the Health Connect revoke. An `intent` marker (the request may or may not have arrived) runs nothing: it is settled
 * by a successful sign-in as the same user, which proves the account is still active and the deletion was not accepted.
 * Until then it is kept, and nothing on this device is cleared or revoked on its strength.
 */
export async function resumePendingLocalReset(): Promise<PendingResetRecovery> {
  // Load the explanation's state first, so a restart shows it for a revoke that already happened.
  setRevokedByDeletion(await getRevokedByDeletionFlag().catch(() => false))
  const pending = await getPendingLocalReset()
  if (!pending) return 'none'
  // An intent is kept whoever is signed in. Nothing here decides that the deletion did not happen: that needs the server,
  // and the device cannot ask it. Only a definitive refusal (the deletion flow) or a completed reset removes the marker.
  if (pending.state === 'intent') return 'intent'
  // Always clear any local in-progress workout during accepted deletion recovery.
  clearStoredWorkoutForUser(pending.sub)
  try {
    await resetLocalHealthState(pending.sub)
    await clearPendingLocalReset()
    return 'done'
  } catch {
    return 'failed'
  }
}

/**
 * idle: not started. running: in progress. finished: settled (none, intent or done). failed: an accepted reset did not
 * complete. Sync is open only when finished, so a failed reset keeps the gate closed until it is retried and succeeds.
 */
export type PendingResetStatus = 'idle' | 'running' | 'finished' | 'failed'

let recoveryStatus: PendingResetStatus = 'idle'
let recovery: Promise<PendingResetRecovery> | null = null
const statusListeners = new Set<(status: PendingResetStatus) => void>()

function setRecoveryStatus(next: PendingResetStatus) {
  recoveryStatus = next
  for (const listener of statusListeners) listener(next)
}

export function pendingResetStatus(): PendingResetStatus {
  return recoveryStatus
}

/** Subscribes to the recovery state, so the UI can show a failure and offer a retry. Called at once with the state. */
export function subscribePendingResetStatus(listener: (status: PendingResetStatus) => void): () => void {
  statusListeners.add(listener)
  listener(recoveryStatus)
  return () => {
    statusListeners.delete(listener)
  }
}

/**
 * Runs the recovery. Passes do not start until it has finished, so a new account's sync cannot run in the middle of a
 * previous account's reset. A failure leaves the gate closed and is surfaced; it is not retried by sync. Only an
 * explicit retry (retryPendingLocalReset) runs it again.
 */
export function startPendingLocalResetRecovery(): Promise<PendingResetRecovery> {
  if (recoveryStatus === 'running' || recoveryStatus === 'finished') return recovery ?? Promise.resolve('none')
  setRecoveryStatus('running')
  recovery = resumePendingLocalReset().then(
    (result) => {
      setRecoveryStatus(result === 'failed' ? 'failed' : 'finished')
      return result
    },
    () => {
      setRecoveryStatus('failed')
      return 'failed' as const
    },
  )
  return recovery
}

/** The explicit retry for a failed recovery: the user asks for it, and only then does the reset run again. */
export function retryPendingLocalReset(): Promise<PendingResetRecovery> {
  // From 'failed' the start function runs the reset again; from 'running' or 'finished' it returns the current run.
  return startPendingLocalResetRecovery()
}
