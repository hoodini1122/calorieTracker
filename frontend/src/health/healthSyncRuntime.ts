import * as hc from '../platform/healthConnect'
import { browserTimeZone, deleteHealthData, postHealthBatch } from '../api/client'
import { IndexedDbPendingStore } from './pendingStore'
import { isPassRunning, syncHealthIfDue, type PassResult, type SyncDeps, type SyncStatus } from './syncHealth'

/**
 * The runtime around the orchestrator: one store for the app's lifetime, progress for the UI, a cancel
 * that the orchestrator honours between steps, and erase. Nothing here logs; health values, ids and
 * tokens never leave this module except to the API and the facade.
 */

/** One store for the app's lifetime: owed batches and the last-success time survive restarts. */
const store = new IndexedDbPendingStore()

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

/** The production wiring of SyncDeps: the facade, the API client, the device clock and zone. */
export function productionSyncDeps(signal?: AbortSignal, onStatus?: SyncDeps['onStatus']): SyncDeps {
  return {
    now: () => Date.now(),
    newId: () => crypto.randomUUID(),
    zone: browserTimeZone,
    getStatus: hc.getStatus,
    getPermissions: hc.getPermissions,
    readChanges: (type, fromToken) => hc.readChanges(type, fromToken),
    readRange: ({ type, fromIso, toIso, pageToken }) => hc.readRange(type, fromIso, toIso, pageToken),
    readDailyTotals: (type, fromDate, toDate) => hc.readDailyTotals(type, fromDate, toDate),
    commit: hc.commit,
    postBatch: postHealthBatch,
    store,
    signal,
    onStatus,
  }
}

/**
 * Runs a pass if one is due (at most every 15 minutes), or now when forced. A forced request while a pass
 * is running joins that pass: the UI shows its progress, and nothing spins. Returns null when throttled.
 */
export function requestHealthSync(opts: { force?: boolean } = {}): Promise<PassResult> | null {
  if (isPassRunning()) {
    return syncHealthIfDue(productionSyncDeps(), opts)
  }
  controller = new AbortController()
  const deps = productionSyncDeps(controller.signal, (type, detail) => emit({ state: 'running', type, detail }))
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

/**
 * Erases the caller's health data. The server is asked first: if that fails, nothing local is forgotten.
 * On success the owed batches and the last-success times are cleared on this device too.
 */
export async function eraseHealthData(): Promise<void> {
  await deleteHealthData()
  for (const type of hc.HC_TYPES) {
    await store.clear(type)
    await store.clearLastSuccess(type)
  }
}
