import * as hc from '../platform/healthConnect'
import { browserTimeZone, postHealthBatch } from '../api/client'
import { IndexedDbPendingStore } from './pendingStore'
import { syncHealthIfDue, type PassResult, type SyncDeps } from './syncHealth'

/** One store for the app's lifetime: owed batches and the last-success time survive restarts. */
const store = new IndexedDbPendingStore()

/** The production wiring of SyncDeps: the facade, the API client, the device clock and zone. */
export function productionSyncDeps(): SyncDeps {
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
  }
}

/** Runs a pass if one is due (at most every 15 minutes), or now when forced. */
export function requestHealthSync(opts: { force?: boolean } = {}): Promise<PassResult> | null {
  return syncHealthIfDue(productionSyncDeps(), opts)
}
