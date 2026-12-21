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
import { packRequests } from '../platform/healthSyncBatches'
import { durableLockSupported } from '../platform/healthDurableLock'
import { BUSY, CANCELLED, UNSUPPORTED, withTypeLock, type LockOptions } from '../platform/healthSyncLock'
import {
  emptyPending,
  StorageUnavailable,
  type BackfillState,
  type PendingState,
  type PendingStore,
} from './pendingStore'
import { pruneUploads, recordUploads, removeEntries, staleEntries, type UploadedMap } from './uploadedRecords'

/**
 * The sync orchestrator (plan §4.3, §6.2). It turns the plugin's pages into accepted batches and
 * enforces the client rules as code:
 *
 * R1 One pass, one stamp. totalsReadAt is taken immediately before the pass's first readDailyTotals
 *    (the aggregate() call), inside the type's lock. Every retry resends the stored stamp.
 * R2 The trailing 30 local days are sent every pass, one entry per day, null where there is no data.
 *    A total that was edited or deleted in Health Connect inside this window is corrected by the next pass.
 * R3 Caps: at most 1000 items and 20000 samples per batch. A 413 splits the batch in half. A record is
 *    never dropped: a single record that is still 413 stays owed and the type reports too_large.
 * R4 Commit after acceptance. A token is committed only when every batch of its pass or backfill was
 *    accepted (2xx). 4xx, 5xx, network errors, aborts and storage failures commit nothing.
 * R5 One serialization point: every token read and commit happens inside withTypeLock. busy ends the
 *    type for this pass.
 * R6 Availability and permissions gate everything. Only GRANTED types are read. DENIED is reported once.
 * R7 Durability. Every batch is saved before it is uploaded, with its batchId and payload. Progress is
 *    saved after each acceptance. A restart resumes from the saved state and replays the same bytes.
 *    If durable storage is unavailable, the type fails with reason "storage" and nothing is committed.
 * R8 Failure of one type does not stop the others, and a pass reports every type's outcome.
 */

export const TOTALS_WINDOW_DAYS = 30
export const BACKFILL_MAX_DAYS = 30
export const MIN_PASS_INTERVAL_MS = 15 * 60 * 1000
export const MAX_ITEMS_PER_BATCH = 1000
export const MAX_SAMPLES_PER_BATCH = 20_000
export const MAX_BACKFILL_PAGES = 500
/** Most records one resync sweep may remove. The rest stay recorded and are swept by a later resync. */
export const MAX_SWEEP_CLAIMS = MAX_ITEMS_PER_BATCH
/**
 * The soft cap on uploaded-record entries. Entries are dropped only when they start before the 30-day window,
 * which no resync can reach again. An in-window entry is never dropped to meet the cap: going over it logs the
 * count (only the count) on that pass and keeps every entry.
 */
export const UPLOADED_SOFT_CAP = 50_000
const DAY_MS = 24 * 60 * 60 * 1000

/** Types whose daily totals the server accepts (dailyTotals is rejected for the rest). */
export const AGGREGATED_TYPES: ReadonlySet<HcType> = new Set<HcType>([
  'STEPS',
  'DISTANCE',
  'ACTIVE_CALORIES',
  'SLEEP_SESSION',
])

/** A record this app uploaded earlier, with the lastModified it sent. The server removes it only if that still matches. */
export interface StaleClaim {
  id: string
  lastModified: string
}

export interface SyncBatch {
  batchId: string
  upserts: HcUpsert[]
  deletions: string[]
  dailyTotals?: HcDailyTotal[]
  totalsReadAt?: string
  staleIds?: StaleClaim[]
}

export interface BatchBody {
  batchId: string
  zone: string
  upserts: HcUpsert[]
  deletions: string[]
  dailyTotals?: HcDailyTotal[]
  totalsReadAt?: string
  staleIds?: StaleClaim[]
}

export type TypeOutcome =
  | {
      status: 'synced'
      /** Deferred removals sent and accepted on this pass, and those still queued after it. */
      deferredSwept?: number
      deferredPending?: number
      batches: number
      records: number
      deletions: number
      dailyTotalDays: number
      /** Uploaded-record entries dropped because they were older than the window. */
      pruned?: number
      /** Uploaded-record entries kept after this pass (the count is logged when it is over the soft cap). */
      uploadedCount?: number
      /** Records a resync sweep was asked to remove, and those deferred to a later resync (over the cap). */
      swept?: number
      sweepDeferred?: number
    }
  | { status: 'denied' }
  | { status: 'busy' }
  | { status: 'cancelled' }
  /** This runtime has no Web Locks (or refuses them): nothing was read, sent or committed. */
  | { status: 'unsupported' }
  | {
      status: 'failed'
      reason: 'network' | 'server' | 'rejected' | 'too_large' | 'storage' | 'backfill' | 'error'
      httpStatus?: number
      message?: string
    }

export interface PassResult {
  /** The Health Connect availability, or null when the runtime itself cannot lock (nothing was checked). */
  availability: HcAvailability | null
  /** 'runtime_unsupported' when this runtime has no Web Locks, so health sync is unavailable here. */
  runtime: 'ok' | 'runtime_unsupported'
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
  /** Overrides UPLOADED_SOFT_CAP (tests). */
  uploadedSoftCap?: number
  lockTimeoutMs?: number
  signal?: AbortSignal
  onStatus?: (type: HcType, status: SyncStatus) => void
}

/** Progress for the UI: queued position, running, and pages done in the current read. */
export type SyncStatus =
  | { state: 'queued'; position: number }
  | { state: 'running' }
  | { state: 'page'; pages: number; records: number }

type Outcome =
  | { kind: 'accepted' }
  | { kind: 'cancelled' }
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

/**
 * The backfill start: max(erasedAt, lastSuccess - 24h, now - 30d), or now - 30d with no success yet. The
 * erase floor is what keeps an erase from being undone by a backfill on this phone.
 */
export function backfillFromMs(nowMs: number, lastSuccessMs: number | null, erasedMs: number | null = null): number {
  const floor = nowMs - BACKFILL_MAX_DAYS * DAY_MS
  const fromSuccess = lastSuccessMs === null ? floor : Math.max(lastSuccessMs - DAY_MS, floor)
  // After an erase, nothing dated before the erase is read from this phone again, whatever the token says.
  return erasedMs === null ? fromSuccess : Math.max(fromSuccess, erasedMs)
}

// ---- batches -------------------------------------------------------------------------------------

/** Splits one page's changes into batches that respect the item and sample caps (R3). */
export function batchesForChanges(upserts: HcUpsert[], deletions: string[], newId: () => string): SyncBatch[] {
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
    ...(batch.staleIds !== undefined ? { staleIds: batch.staleIds } : {}),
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

/** Keeps the uploaded-record map and the deferred queue in step with what the server accepted. */
async function recordAccepted(type: HcType, batch: SyncBatch, store: PendingStore): Promise<void> {
  if (batch.upserts.length === 0 && batch.deletions.length === 0) return
  let map: UploadedMap = await store.uploaded(type)
  map = recordUploads(map, batch.upserts)
  map = removeEntries(map, batch.deletions)
  await store.saveUploaded(type, map)
  // A queued removal for a record that is in Health Connect again (or was just deleted) is no longer ours to send.
  const gone = new Set([...batch.upserts.map((u) => u.id), ...batch.deletions])
  const queue = await store.deferred(type)
  if (queue.some((c) => gone.has(c.id))) await store.saveDeferred(type, queue.filter((c) => !gone.has(c.id)))
}

/**
 * Sends up to MAX_SWEEP_CLAIMS deferred removals, oldest first. A claim leaves the queue only when the server
 * accepts its batch. A refused or failed batch keeps every entry and does not fail the pass: the claims are
 * exact (id and lastModified), so sending them again is always safe.
 */
async function drainDeferred(type: HcType, deps: SyncDeps): Promise<{ swept: number; pending: number }> {
  const queue = await deps.store.deferred(type)
  const cap = deps.uploadedSoftCap ?? UPLOADED_SOFT_CAP
  if (queue.length > cap) {
    console.warn(`health sync: ${queue.length} deferred removals are queued, above the soft cap of ${cap}; none were dropped`)
  }
  if (queue.length === 0) return { swept: 0, pending: 0 }
  const batch = queue.slice(0, MAX_SWEEP_CLAIMS)
  const outcome = await send(type, { batchId: deps.newId(), upserts: [], deletions: [], staleIds: batch }, deps)
  if (outcome.kind !== 'accepted') return { swept: 0, pending: queue.length }
  const sent = new Set(batch.map((c) => c.id))
  const remaining = (await deps.store.deferred(type)).filter((c) => !sent.has(c.id))
  await deps.store.saveDeferred(type, remaining)
  return { swept: batch.length, pending: remaining.length }
}

/**
 * Drops uploaded-record entries older than the backfill window, and reports how many were dropped and how many
 * are kept. Over the soft cap it logs the count only (never an id or a value) and drops nothing more.
 */
async function pruneUploaded(type: HcType, deps: SyncDeps): Promise<{ pruned: number; count: number }> {
  const { map, pruned } = pruneUploads(await deps.store.uploaded(type), deps.now() - BACKFILL_MAX_DAYS * DAY_MS)
  if (pruned > 0) await deps.store.saveUploaded(type, map)
  const count = Object.keys(map).length
  const cap = deps.uploadedSoftCap ?? UPLOADED_SOFT_CAP
  if (count > cap) {
    console.warn(`health sync: ${count} uploaded-record entries are in the window, above the soft cap of ${cap}; none were dropped`)
  }
  return { pruned, count }
}

/**
 * Sends a list of owed batches in order, saving before each send and after each acceptance (R7). A 413
 * replaces the batch with its halves in the saved state before retrying. Returns the first failure.
 */
async function flushOwed(
  type: HcType,
  owed: SyncBatch[],
  save: () => Promise<void>,
  deps: SyncDeps,
): Promise<{ ok: true } | { ok: false; outcome: Outcome }> {
  while (owed.length > 0) {
    // An abort stops the flush between batches. Whatever is owed stays saved for the next pass.
    if (deps.signal?.aborted) return { ok: false, outcome: { kind: 'cancelled' } }
    const batch = owed[0]!
    await save() // the batch is durable before it is uploaded
    const outcome = await send(type, batch, deps)
    if (outcome.kind === 'accepted') {
      await recordAccepted(type, batch, deps.store)
      owed.shift()
      await save()
      continue
    }
    if (outcome.kind === 'too_large') {
      const halves = splitBatch(batch, deps.newId)
      if (!halves) return { ok: false, outcome }
      owed.splice(0, 1, ...halves)
      await save()
      continue
    }
    return { ok: false, outcome }
  }
  return { ok: true }
}

// ---- one type ------------------------------------------------------------------------------------

function toFailure(outcome: Outcome): TypeOutcome {
  switch (outcome.kind) {
    case 'cancelled':
      return { status: 'cancelled' }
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

/** Commits a token. Only reached inside the type's Web Lock, which the browser does not revoke from a live holder. */
async function commitToken(type: HcType, token: string, deps: SyncDeps): Promise<void> {
  await deps.commit(type, token)
}

type Section = { kind: 'done'; outcome: TypeOutcome } | { kind: 'backfill' }

/** The incremental locked section: owed batches, then the stamped totals, then pages; commit at the end. */
async function incremental(type: HcType, deps: SyncDeps): Promise<Section> {
  const state: PendingState = (await deps.store.load(type)) ?? emptyPending()
  const save = () => deps.store.save(type, state)
  let synced = { batches: 0, records: 0, deletions: 0, dailyTotalDays: 0 }
  let syncPages = 0
  const { pruned, count: uploadedCount } = await pruneUploaded(type, deps)

  // R7: owed batches first, with their original stamps.
  let flushed = await flushOwed(type, state.batches, save, deps)
  if (!flushed.ok) return { kind: 'done', outcome: toFailure(flushed.outcome) }

  if (!state.passOpen) {
    state.passOpen = true
    state.cursor = null
    if (AGGREGATED_TYPES.has(type)) {
      const nowMs = deps.now()
      // After an erase, the days up to and including the erase's local date are not sent, so deleted
      // data is not re-sent from the trailing window. Newer days are sent as they arrive. The rule ends
      // on its own as the window moves past the erase date.
      const erasedMs = await deps.store.erasedAt()
      const dates = trailingWindow(nowMs).dates.filter((d) => erasedMs === null || d > localDate(erasedMs))
      if (dates.length > 0) {
        // R1: the stamp is taken immediately before the first aggregate() call of the pass.
        const totalsReadAt = new Date(nowMs).toISOString()
        const totals = fillWindow(dates, await deps.readDailyTotals(type, dates[0]!, dates[dates.length - 1]!))
        state.batches.push({ batchId: deps.newId(), upserts: [], deletions: [], dailyTotals: totals, totalsReadAt })
        synced = { ...synced, dailyTotalDays: totals.length }
      }
    }
    await save()
    flushed = await flushOwed(type, state.batches, save, deps)
    if (!flushed.ok) return { kind: 'done', outcome: toFailure(flushed.outcome) }
  }

  for (;;) {
    if (deps.signal?.aborted) {
      await save()
      return { kind: 'done', outcome: { status: 'cancelled' } }
    }
    const page = await deps.readChanges(type, state.cursor ?? undefined)
    if (page.backfillRequired) {
      // No usable cursor (first sync, or expired): drop the open pass; the backfill takes over.
      await deps.store.save(type, { ...state, batches: [], cursor: null, passOpen: false })
      return { kind: 'backfill' }
    }
    // R4: the cursor advances in durable state, but the token is committed only at the end of the pass.
    state.cursor = page.nextToken
    syncPages += 1
    for (const b of batchesForChanges(page.upserts, page.deletions, deps.newId)) {
      state.batches.push(b)
      synced = {
        ...synced,
        batches: synced.batches + 1,
        records: synced.records + b.upserts.length,
        deletions: synced.deletions + b.deletions.length,
      }
    }
    await save()
    flushed = await flushOwed(type, state.batches, save, deps)
    if (!flushed.ok) return { kind: 'done', outcome: toFailure(flushed.outcome) }
    deps.onStatus?.(type, { state: 'page', pages: syncPages, records: synced.records })
    if (!page.hasMore || page.nextToken === null) break
  }

  // Drain deferred removals before the commit. Each claim is exact, so a claim for a row already gone is a no-op.
  const drained = await drainDeferred(type, deps)
  // R4: every page of the pass was accepted; only now is the token committed.
  if (state.cursor !== null) await commitToken(type, state.cursor, deps)
  await deps.store.clear(type)
  await deps.store.setLastSuccessAt(type, deps.now())
  return {
    kind: 'done',
    outcome: {
      status: 'synced',
      ...synced,
      pruned,
      uploadedCount,
      deferredSwept: drained.swept,
      deferredPending: drained.pending,
    },
  }
}

/**
 * The backfill, run inside the type's lock. Its progress is durable: the token and window are fixed when
 * it starts (inside the lock), and each page's batches are owed until accepted. A failure or a restart
 * resumes at the failed request, and the token is committed only after the last page is accepted.
 */
async function backfillStep(type: HcType, deps: SyncDeps): Promise<TypeOutcome> {
  const stored = await deps.store.load(type)
  let backfill: BackfillState | null = stored?.backfill ?? null
  const save = async () => {
    const current = (await deps.store.load(type)) ?? emptyPending()
    await deps.store.save(type, { ...current, backfill })
  }

  if (!backfill) {
    const nowMs = deps.now()
    const last = await deps.store.lastSuccessAt(type)
    const erasedMs = await deps.store.erasedAt()
    const started = await deps.readChanges(type)
    if (!started.backfillRequired || started.nextToken === null) {
      throw new Error('no fresh token for backfill')
    }
    backfill = {
      token: started.nextToken,
      fromIso: new Date(backfillFromMs(nowMs, last, erasedMs)).toISOString(),
      toIso: new Date(nowMs).toISOString(),
      nextPageToken: null,
      started: false,
      pagesDone: 0,
      owed: [],
      seen: [],
    }
    await save()
  }

  let records = 0
  for (;;) {
    if (backfill.owed.length > 0) {
      const flushed = await flushOwed(type, backfill.owed, save, deps)
      if (!flushed.ok) return toFailure(flushed.outcome)
    }
    if (backfill.started && backfill.nextPageToken === null) break
    if (deps.signal?.aborted) {
      await save()
      return { status: 'cancelled' }
    }
    if (backfill.pagesDone >= MAX_BACKFILL_PAGES) {
      return { status: 'failed', reason: 'backfill', message: 'page_limit' }
    }
    const page = await deps.readRange({
      type,
      fromIso: backfill.fromIso,
      toIso: backfill.toIso,
      pageToken: backfill.nextPageToken ?? undefined,
    })
    backfill.started = true
    backfill.pagesDone += 1
    backfill.seen.push(...page.records.map((r) => r.id))
    backfill.owed = batchesForChanges(page.records, [], deps.newId)
    records += page.records.length
    backfill.nextPageToken = page.nextPageToken
    await save() // the page's batches are durable before the first upload
    deps.onStatus?.(type, { state: 'page', pages: backfill.pagesDone, records })
  }

  // Resync sweep (every page is accepted, nothing is committed yet). Remove the records this app uploaded
  // earlier, inside the window, that Health Connect did not report. Each is named with the lastModified it
  // uploaded, so the server removes only the row this app wrote. The sweep is one batch, sent before the commit:
  // if it fails, nothing is committed and the backfill resumes here.
  const { pruned } = await pruneUploaded(type, deps)
  const stale = staleEntries(await deps.store.uploaded(type), backfill.fromIso, backfill.toIso, new Set(backfill.seen))
  const claims = stale.slice(0, MAX_SWEEP_CLAIMS)
  const deferredClaims = stale.slice(claims.length)
  const sweepDeferred = deferredClaims.length
  if (claims.length > 0) {
    backfill.owed = [{ batchId: deps.newId(), upserts: [], deletions: [], staleIds: claims }]
    const swept = await flushOwed(type, backfill.owed, save, deps)
    if (!swept.ok) return toFailure(swept.outcome)
  }
  // The claims the server accepted leave the map. The rest move to the durable queue, which later passes drain.
  if (deferredClaims.length > 0) {
    await deps.store.saveDeferred(type, [...(await deps.store.deferred(type)), ...deferredClaims])
  }
  if (stale.length > 0) {
    await deps.store.saveUploaded(type, removeEntries(await deps.store.uploaded(type), stale.map((c) => c.id)))
  }

  // Every page is accepted. Commit the token that was fixed when the backfill started.
  await commitToken(type, backfill.token, deps)
  await deps.store.setLastSuccessAt(type, deps.now())
  const current = (await deps.store.load(type)) ?? emptyPending()
  await deps.store.save(type, { ...current, backfill: null })
  return {
    status: 'synced',
    batches: 0,
    records,
    deletions: 0,
    dailyTotalDays: 0,
    pruned,
    swept: claims.length,
    sweepDeferred,
  }
}

async function runLocked(
  type: HcType,
  lock: LockOptions,
  task: () => Promise<TypeOutcome>,
): Promise<TypeOutcome> {
  const outcome = await withTypeLock(type, task, lock)
  if (outcome === BUSY) return { status: 'busy' }
  if (outcome === CANCELLED) return { status: 'cancelled' }
  if (outcome === UNSUPPORTED) return { status: 'unsupported' }
  return outcome
}

async function runType(type: HcType, deps: SyncDeps): Promise<TypeOutcome> {
  const lock: LockOptions = {
    timeoutMs: deps.lockTimeoutMs,
    signal: deps.signal,
    onQueued: (position) => deps.onStatus?.(type, { state: 'queued', position }),
  }
  try {
    deps.onStatus?.(type, { state: 'running' })
    // A backfill that was in progress resumes first. Incremental never runs over it: committing a
    // newer cursor before an older backfill finishes would roll the token back.
    const pending = await deps.store.load(type)
    if (pending?.backfill) return await runLocked(type, lock, () => backfillStep(type, deps))

    const section = await withTypeLock(type, () => incremental(type, deps), lock)
    if (section === BUSY) return { status: 'busy' }
    if (section === CANCELLED) return { status: 'cancelled' }
    if (section === UNSUPPORTED) return { status: 'unsupported' }
    if (section.kind === 'done') return section.outcome

    return await runLocked(type, lock, () => backfillStep(type, deps))
  } catch (error) {
    if (error instanceof StorageUnavailable) {
      return { status: 'failed', reason: 'storage', message: error.message }
    }
    return { status: 'failed', reason: 'error', message: error instanceof Error ? error.message : String(error) }
  }
}

// ---- one pass ------------------------------------------------------------------------------------

/**
 * One pass over all types. Availability is checked first; only `available` reads anything (R6). A busy
 * or failed type does not stop the others (R8). Each type runs once per pass; nothing loops.
 */
export async function runHealthSyncPass(deps: SyncDeps): Promise<PassResult> {
  if (!durableLockSupported()) {
    // Fail closed: no status read, no permission read, no read, upload or commit.
    return { availability: null, runtime: 'runtime_unsupported', types: {} }
  }
  const status = await deps.getStatus()
  const result: PassResult = { availability: status.availability, runtime: 'ok', types: {} }
  if (status.availability !== 'available') return result

  const permissions = await deps.getPermissions()
  for (const type of HC_TYPES) {
    if (deps.signal?.aborted) break
    if (permissions[type] !== 'GRANTED') {
      result.types[type] = { status: 'denied' }
      continue
    }
    result.types[type] = await runType(type, deps)
    if (result.types[type]?.status === 'unsupported') result.runtime = 'runtime_unsupported'
  }
  return result
}

// ---- entry point: throttle and one pass at a time ------------------------------------------------

let lastPassAt = Number.NEGATIVE_INFINITY
let inFlight: Promise<PassResult> | null = null

/**
 * Runs a pass if the last one is older than MIN_PASS_INTERVAL_MS (or `force` is set). A pass already in
 * flight is joined, never duplicated. The throttle clock starts before the pass, so a throw still counts.
 * Returns null when throttled.
 */
export function syncHealthIfDue(deps: SyncDeps, opts: { force?: boolean } = {}): Promise<PassResult> | null {
  if (inFlight) return inFlight
  if (!opts.force && deps.now() - lastPassAt < MIN_PASS_INTERVAL_MS) return null
  lastPassAt = deps.now()
  inFlight = runHealthSyncPass(deps).finally(() => {
    inFlight = null
  })
  return inFlight
}

/** True while a pass is running, so a caller can tell a join from a new pass. */
export function isPassRunning(): boolean {
  return inFlight !== null
}

/**
 * Resolves when the in-flight pass, if any, has settled (finished, cancelled or failed). Erase uses it
 * after aborting a pass, so no owed state is written after the erase clears it.
 */
export function waitForInFlightPass(): Promise<void> {
  return inFlight ? inFlight.then(() => undefined, () => undefined) : Promise.resolve()
}

/** Test hook: forget the throttle and any in-flight pass. */
export function resetSyncThrottleForTests(): void {
  lastPassAt = Number.NEGATIVE_INFINITY
  inFlight = null
}
