import {
  HC_TYPES,
  type HcAvailability,
  type HcChangesPage,
  type HcDailyTotal,
  type HcPermissions,
  type HcRangePage,
  type HcStatus,
  type HcType,
  type HcUpsert,
} from '../platform/healthConnect'
import { backfillWindow } from '../platform/healthConnectBackfill'
import { packRequests } from '../platform/healthSyncBatches'
import { BUSY, CANCELLED, withTypeLock } from '../platform/healthSyncLock'
import type { PendingState, PendingStore } from './pendingStore'

/**
 * The sync orchestrator (plan §4.3, §6.2). It turns the plugin's pages into accepted batches and
 * enforces the client rules from the architect's memo as code, here, in one place:
 *
 * R1 One pass, one stamp. totalsReadAt is taken immediately before the pass's first readDailyTotals
 *    (the aggregate() call). It is stored with the batch, and every retry resends that same stamp.
 * R2 The trailing window is sent on every pass: the last 7 local days, one entry per day, null where
 *    there is no data. "No data" is a value, so a day that fell to zero is corrected on the next pass.
 * R3 Caps: at most 1000 items and 20000 samples per batch. Records are packed whole. A batch the
 *    server refuses with 413 is split in half and resent; a record is never dropped.
 * R4 Commit after acceptance. A type's change token is committed only when every page of the pass
 *    was accepted (2xx). 4xx, 5xx and network errors leave it where it was.
 * R5 One serialization point: every token read and commit goes through the facade's withTypeLock,
 *    via backfillWindow and the locked section below. BUSY ends that type for this pass.
 * R6 Availability and permissions gate everything. Only GRANTED types are read. A DENIED type is
 *    reported once and never retried.
 * R7 One failing type does not stop the others. A pass is resumable: owed batches and the uncommitted
 *    cursor are persisted, so the next pass resends the same batches with the same stamp.
 */

export const TOTALS_WINDOW_DAYS = 7
export const BACKFILL_MAX_DAYS = 30
export const MIN_PASS_INTERVAL_MS = 15 * 60 * 1000
export const MAX_ITEMS_PER_BATCH = 1000
export const MAX_SAMPLES_PER_BATCH = 20_000
const DAY_MS = 24 * 60 * 60 * 1000

/** Types whose daily totals the server accepts (dailyTotals is rejected for the rest). */
export const AGGREGATED_TYPES: ReadonlySet<HcType> = new Set<HcType>([
  'STEPS',
  'DISTANCE',
  'ACTIVE_CALORIES',
  'SLEEP_SESSION',
])

export interface SyncBatch {
  batchId: string
  upserts: HcUpsert[]
  deletions: string[]
  dailyTotals?: HcDailyTotal[]
  totalsReadAt?: string
}

export interface BatchBody {
  batchId: string
  zone: string
  upserts: HcUpsert[]
  deletions: string[]
  dailyTotals?: HcDailyTotal[]
  totalsReadAt?: string
}

export type TypeOutcome =
  | { status: 'synced'; batches: number; records: number; deletions: number; dailyTotalDays: number }
  | { status: 'denied' }
  | { status: 'busy' }
  | { status: 'cancelled' }
  | { status: 'failed'; reason: 'network' | 'server' | 'rejected' | 'too_large' | 'backfill' | 'error'; httpStatus?: number; message?: string }

export interface PassResult {
  availability: HcAvailability
  types: Partial<Record<HcType, TypeOutcome>>
}

export interface SyncDeps {
  now(): number
  newId(): string
  zone(): string
  getStatus(): Promise<HcStatus>
  getPermissions(): Promise<HcPermissions>
  readChanges(type: HcType, fromToken?: string): Promise<HcChangesPage>
  readRange(args: { type: HcType; fromIso: string; toIso: string; pageToken?: string }): Promise<HcRangePage>
  readDailyTotals(type: HcType, fromDate: string, toDate: string): Promise<HcDailyTotal[]>
  commit(type: HcType, token: string): Promise<void>
  /** Resolves the HTTP status. Throws on a network error (no response). */
  postBatch(type: HcType, body: BatchBody): Promise<number>
  store: PendingStore
  lockTimeoutMs?: number
  signal?: AbortSignal
  onStatus?: (type: HcType, status: { state: 'queued'; position: number } | { state: 'running' }) => void
}

type Outcome =
  | { kind: 'accepted' }
  | { kind: 'too_large' }
  | { kind: 'rejected'; httpStatus: number }
  | { kind: 'failed'; httpStatus: number | 0 }

// ---- dates and windows ---------------------------------------------------------------------------

/** The device's local calendar date for an instant, as yyyy-mm-dd. */
export function localDate(ms: number): string {
  const d = new Date(ms)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** The trailing window: the last TOTALS_WINDOW_DAYS local dates, inclusive of today. */
export function trailingWindow(nowMs: number): { from: string; to: string; dates: string[] } {
  const dates: string[] = []
  for (let i = TOTALS_WINDOW_DAYS - 1; i >= 0; i--) dates.push(localDate(nowMs - i * DAY_MS))
  return { from: dates[0]!, to: dates[dates.length - 1]!, dates }
}

/** One entry per window date; a date the plugin did not return is null (no data), never zero. */
export function fillWindow(dates: string[], totals: HcDailyTotal[]): HcDailyTotal[] {
  const byDate = new Map(totals.map((t) => [t.date, t.value]))
  return dates.map((date) => ({ date, value: byDate.get(date) ?? null }))
}

/** The backfill start: max(lastSuccess - 24h, now - 30d), or now - 30d with no success yet. */
export function backfillFromMs(nowMs: number, lastSuccessMs: number | null): number {
  const floor = nowMs - BACKFILL_MAX_DAYS * DAY_MS
  return lastSuccessMs === null ? floor : Math.max(lastSuccessMs - DAY_MS, floor)
}

// ---- batches -------------------------------------------------------------------------------------

/** Splits one page's changes into batches that respect the item and sample caps (R3). */
export function batchesForChanges(
  upserts: HcUpsert[],
  deletions: string[],
  newId: () => string,
): SyncBatch[] {
  const batches: SyncBatch[] = []
  for (const request of packRequests(upserts, MAX_SAMPLES_PER_BATCH, MAX_ITEMS_PER_BATCH)) {
    batches.push({ batchId: newId(), upserts: request, deletions: [] })
  }
  for (let i = 0; i < deletions.length; i += MAX_ITEMS_PER_BATCH) {
    batches.push({ batchId: newId(), upserts: [], deletions: deletions.slice(i, i + MAX_ITEMS_PER_BATCH) })
  }
  return batches
}

/** Splits a batch in half for a 413. Returns null when it cannot be split (a single record). */
export function splitBatch(batch: SyncBatch, newId: () => string): SyncBatch[] | null {
  if (batch.upserts.length > 1) {
    const mid = Math.ceil(batch.upserts.length / 2)
    return [
      { ...batch, batchId: newId(), upserts: batch.upserts.slice(0, mid) },
      { batchId: newId(), upserts: batch.upserts.slice(mid), deletions: [] },
    ]
  }
  if (batch.deletions.length > 1) {
    const mid = Math.ceil(batch.deletions.length / 2)
    return [
      { ...batch, batchId: newId(), deletions: batch.deletions.slice(0, mid) },
      { batchId: newId(), upserts: [], deletions: batch.deletions.slice(mid) },
    ]
  }
  return null
}

function bodyOf(batch: SyncBatch, zone: string): BatchBody {
  return {
    batchId: batch.batchId,
    zone,
    upserts: batch.upserts,
    deletions: batch.deletions,
    ...(batch.dailyTotals !== undefined ? { dailyTotals: batch.dailyTotals, totalsReadAt: batch.totalsReadAt } : {}),
  }
}

async function send(type: HcType, batch: SyncBatch, deps: SyncDeps): Promise<Outcome> {
  let httpStatus: number
  try {
    httpStatus = await deps.postBatch(type, bodyOf(batch, deps.zone()))
  } catch {
    return { kind: 'failed', httpStatus: 0 }
  }
  if (httpStatus >= 200 && httpStatus < 300) return { kind: 'accepted' }
  if (httpStatus === 413) return { kind: 'too_large' }
  if (httpStatus >= 400 && httpStatus < 500) return { kind: 'rejected', httpStatus }
  return { kind: 'failed', httpStatus }
}

/** Sends a batch, splitting on 413 until it fits. Never drops a record: an unsplittable 413 fails. */
async function sendSplitting(type: HcType, batch: SyncBatch, deps: SyncDeps): Promise<Outcome> {
  const outcome = await send(type, batch, deps)
  if (outcome.kind !== 'too_large') return outcome
  const halves = splitBatch(batch, deps.newId)
  if (!halves) return { kind: 'failed', httpStatus: 413 }
  for (const half of halves) {
    const result = await sendSplitting(type, half, deps)
    if (result.kind !== 'accepted') return result
  }
  return { kind: 'accepted' }
}

/**
 * Sends the owed batches in order, persisting after each acceptance. A 413 replaces the batch with its
 * halves in the persisted state before retrying, so a restart resends exactly what is still owed.
 */
async function flush(type: HcType, state: PendingState, deps: SyncDeps): Promise<{ ok: true } | { ok: false; outcome: Outcome }> {
  while (state.batches.length > 0) {
    const batch = state.batches[0]!
    const outcome = await send(type, batch, deps)
    if (outcome.kind === 'accepted') {
      state.batches.shift()
      deps.store.save(type, state)
      continue
    }
    if (outcome.kind === 'too_large') {
      const halves = splitBatch(batch, deps.newId)
      if (!halves) return { ok: false, outcome }
      state.batches.splice(0, 1, ...halves)
      deps.store.save(type, state)
      continue
    }
    return { ok: false, outcome }
  }
  return { ok: true }
}

// ---- one type ------------------------------------------------------------------------------------

type Section = { kind: 'done'; outcome: TypeOutcome } | { kind: 'backfill' }

function toFailure(outcome: Outcome): TypeOutcome {
  switch (outcome.kind) {
    case 'too_large':
      return { status: 'failed', reason: 'too_large', httpStatus: 413 }
    case 'rejected':
      return { status: 'failed', reason: 'rejected', httpStatus: outcome.httpStatus }
    case 'failed':
      return outcome.httpStatus === 0
        ? { status: 'failed', reason: 'network' }
        : { status: 'failed', reason: 'server', httpStatus: outcome.httpStatus }
    default:
      return { status: 'failed', reason: 'error' }
  }
}

/** The locked section: owed batches, the stamped totals batch, and the pages, committed at the end. */
async function incremental(type: HcType, deps: SyncDeps): Promise<Section> {
  const state: PendingState = deps.store.load(type) ?? { batches: [], cursor: null, passOpen: false }
  let synced = { batches: 0, records: 0, deletions: 0, dailyTotalDays: 0 }

  // R7: owed batches first, with their original stamps.
  let flushed = await flush(type, state, deps)
  if (!flushed.ok) {
    deps.store.save(type, state)
    return { kind: 'done', outcome: toFailure(flushed.outcome) }
  }

  if (!state.passOpen) {
    state.passOpen = true
    state.cursor = null
    if (AGGREGATED_TYPES.has(type)) {
      const nowMs = deps.now()
      const window = trailingWindow(nowMs)
      // R1: the stamp is taken immediately before the first aggregate() call of the pass.
      const totalsReadAt = new Date(nowMs).toISOString()
      const totals = fillWindow(window.dates, await deps.readDailyTotals(type, window.from, window.to))
      state.batches.push({ batchId: deps.newId(), upserts: [], deletions: [], dailyTotals: totals, totalsReadAt })
      synced = { ...synced, dailyTotalDays: totals.length }
    }
    deps.store.save(type, state)
    flushed = await flush(type, state, deps)
    if (!flushed.ok) {
      deps.store.save(type, state)
      return { kind: 'done', outcome: toFailure(flushed.outcome) }
    }
  }

  for (;;) {
    if (deps.signal?.aborted) {
      deps.store.save(type, state)
      return { kind: 'done', outcome: { status: 'cancelled' } }
    }
    const page = await deps.readChanges(type, state.cursor ?? undefined)
    if (page.backfillRequired) {
      // No usable cursor (first sync, or expired). Drop the open pass; backfill takes over.
      deps.store.save(type, { batches: [], cursor: null, passOpen: false })
      return { kind: 'backfill' }
    }
    // R4: the cursor advances in memory and on disk, but the token is committed only at the end.
    state.cursor = page.nextToken
    const batches = batchesForChanges(page.upserts, page.deletions, deps.newId)
    for (const b of batches) {
      state.batches.push(b)
      synced = {
        ...synced,
        batches: synced.batches + 1,
        records: synced.records + b.upserts.length,
        deletions: synced.deletions + b.deletions.length,
      }
    }
    deps.store.save(type, state)
    flushed = await flush(type, state, deps)
    if (!flushed.ok) {
      deps.store.save(type, state)
      return { kind: 'done', outcome: toFailure(flushed.outcome) }
    }
    if (!page.hasMore || page.nextToken === null) break
  }

  // R4: every page of the pass was accepted; now, and only now, commit the token.
  if (state.cursor !== null) await deps.commit(type, state.cursor)
  deps.store.clear(type)
  deps.store.setLastSuccessAt(type, deps.now())
  return { kind: 'done', outcome: { status: 'synced', ...synced } }
}

/** Backfill after tokenExpired or a first sync. The window and token are derived inside the slot. */
async function backfill(type: HcType, deps: SyncDeps): Promise<TypeOutcome> {
  let records = 0
  const result = await backfillWindow({
    type,
    prepare: async () => {
      const nowMs = deps.now()
      const page = await deps.readChanges(type)
      if (!page.backfillRequired || page.nextToken === null) {
        throw new Error('no fresh token for backfill')
      }
      return {
        token: page.nextToken,
        fromIso: new Date(backfillFromMs(nowMs, deps.store.lastSuccessAt(type))).toISOString(),
        toIso: new Date(nowMs).toISOString(),
      }
    },
    readRange: deps.readRange,
    pushPage: async (upserts) => {
      records += upserts.length
      for (const request of packRequests(upserts, MAX_SAMPLES_PER_BATCH, MAX_ITEMS_PER_BATCH)) {
        const outcome = await sendSplitting(type, { batchId: deps.newId(), upserts: request, deletions: [] }, deps)
        if (outcome.kind !== 'accepted') return false
      }
      return true
    },
    commit: deps.commit,
    signal: deps.signal,
    onQueued: (position) => deps.onStatus?.(type, { state: 'queued', position }),
    lockTimeoutMs: deps.lockTimeoutMs,
  })
  if (result.status === 'committed') {
    deps.store.setLastSuccessAt(type, deps.now())
    return { status: 'synced', batches: 0, records, deletions: 0, dailyTotalDays: 0 }
  }
  if (result.status === 'busy') return { status: 'busy' }
  if (result.status === 'cancelled') return { status: 'cancelled' }
  return { status: 'failed', reason: 'backfill', message: result.reason }
}

async function runType(type: HcType, deps: SyncDeps): Promise<TypeOutcome> {
  try {
    deps.onStatus?.(type, { state: 'running' })
    const section = await withTypeLock(type, () => incremental(type, deps), {
      timeoutMs: deps.lockTimeoutMs,
      signal: deps.signal,
      onQueued: (position) => deps.onStatus?.(type, { state: 'queued', position }),
    })
    if (section === BUSY) return { status: 'busy' }
    if (section === CANCELLED) return { status: 'cancelled' }
    if (section.kind === 'done') return section.outcome
    return await backfill(type, deps)
  } catch (error) {
    return { status: 'failed', reason: 'error', message: error instanceof Error ? error.message : String(error) }
  }
}

// ---- one pass ------------------------------------------------------------------------------------

/**
 * One pass over all types. Availability is checked first; only `available` reads anything (R6). A
 * busy or failed type does not stop the others (R7). Each type runs once per pass; nothing loops.
 */
export async function runHealthSyncPass(deps: SyncDeps): Promise<PassResult> {
  const status = await deps.getStatus()
  const result: PassResult = { availability: status.availability, types: {} }
  if (status.availability !== 'available') return result

  const permissions = await deps.getPermissions()
  for (const type of HC_TYPES) {
    if (deps.signal?.aborted) break
    if (permissions[type] !== 'GRANTED') {
      result.types[type] = { status: 'denied' }
      continue
    }
    result.types[type] = await runType(type, deps)
  }
  return result
}

// ---- entry point: throttle and one pass at a time ------------------------------------------------

let lastPassAt = Number.NEGATIVE_INFINITY
let inFlight: Promise<PassResult> | null = null

/**
 * Runs a pass if the last one is older than MIN_PASS_INTERVAL_MS (or `force` is set). A pass already in
 * flight is joined, never duplicated. Returns null when throttled.
 */
export function syncHealthIfDue(
  deps: SyncDeps,
  opts: { force?: boolean } = {},
): Promise<PassResult> | null {
  if (inFlight) return inFlight
  if (!opts.force && deps.now() - lastPassAt < MIN_PASS_INTERVAL_MS) return null
  lastPassAt = deps.now()
  inFlight = runHealthSyncPass(deps).finally(() => {
    inFlight = null
  })
  return inFlight
}

/** Test hook: forget the throttle and any in-flight pass. */
export function resetSyncThrottleForTests(): void {
  lastPassAt = Number.NEGATIVE_INFINITY
  inFlight = null
}
