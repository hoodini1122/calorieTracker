import type { HcRangePage, HcType, HcUpsert } from './healthConnect'
import { BUSY, CANCELLED, UNSUPPORTED, withTypeLock } from './healthSyncLock'

/**
 * Backfill protocol for one type and one window (plan §4.3 resume rule). M5's sync code calls this
 * rather than reimplementing it:
 *
 * 1. Serialized per record type through withTypeLock (healthSyncLock.ts). Every token read and commit
 *    happens inside the slot.
 * 2. prepare() runs inside the slot, after the grant. It returns the fresh token and the window
 *    (fromIso, toIso). The window is therefore derived from committed state at grant time, never from
 *    a value computed before a queued run waited. A queued run cannot read a stale range and then
 *    commit a token for it.
 * 3. Pages are read one bounded call at a time, from the first page to done. Each page is pushed
 *    before the next is read. A rejected push stops the backfill.
 * 4. The token is committed only after every page of the window was accepted. A cancelled, rejected
 *    or over-long backfill commits nothing, so the next sync backfills again. Pages already pushed
 *    are harmless: the server dedupes by record id.
 * 5. The page count is hard-capped, so a runaway window cannot loop forever.
 * 6. Waiting for the slot is observable and cancellable: onQueued(position) reports the queue
 *    position, and signal aborts the wait (the result is cancelled, with nothing read). If the wait
 *    exceeds lockTimeoutMs the result is busy, also with nothing read.
 *
 * Limit: during a run, signal is checked between page reads, pushes and the commit. A native read
 * already in flight cannot be interrupted from here, so cancellation stops the next step, not the
 * wait. Aborting inside a native call needs plugin work, which M5 owns if the wait matters. Either
 * way, an aborted run commits nothing.
 */

/** Hard cap on pages per backfill. At 100 heart-rate records per page this is 50,000 records. */
export const MAX_BACKFILL_PAGES = 500

export interface BackfillProgress {
  pagesDone: number
  recordsDone: number
  /** True on the last page, before the commit. */
  done: boolean
}

export type BackfillResult =
  | { status: 'committed'; pages: number; records: number }
  | { status: 'cancelled'; pages: number; records: number }
  | { status: 'failed'; pages: number; records: number; reason: 'push_rejected' | 'page_limit' }
  | { status: typeof BUSY }
  | { status: 'unsupported' }

/** The window and the token, derived inside the slot. */
export interface BackfillWindow {
  token: string
  fromIso: string
  toIso: string
}

export interface BackfillOptions {
  type: HcType
  /** Derives the token and window at grant time (see rule 2). Called only while holding the slot. */
  prepare: () => Promise<BackfillWindow>
  readRange: (args: {
    type: HcType
    fromIso: string
    toIso: string
    pageToken?: string
  }) => Promise<HcRangePage>
  /** Sends one batch; resolves true only when the server accepted it (2xx). */
  pushPage: (records: HcUpsert[]) => Promise<boolean>
  commit: (type: HcType, token: string) => Promise<void>
  signal?: AbortSignal
  onQueued?: (position: number) => void
  lockTimeoutMs?: number
  onProgress?: (progress: BackfillProgress) => void
  maxPages?: number
}

/** Backfills one window and commits its token only when every page was accepted. */
export async function backfillWindow(opts: BackfillOptions): Promise<BackfillResult> {
  const result = await withTypeLock(opts.type, () => runBackfill(opts), {
    timeoutMs: opts.lockTimeoutMs,
    signal: opts.signal,
    onQueued: opts.onQueued,
  })
  if (result === BUSY) return { status: BUSY }
  if (result === CANCELLED) return { status: 'cancelled', pages: 0, records: 0 }
  if (result === UNSUPPORTED) return { status: 'unsupported' }
  return result
}

async function runBackfill(opts: BackfillOptions): Promise<BackfillResult> {
  const maxPages = opts.maxPages ?? MAX_BACKFILL_PAGES
  const window = await opts.prepare()
  let pages = 0
  let records = 0
  let pageToken: string | undefined

  for (;;) {
    if (opts.signal?.aborted) return { status: 'cancelled', pages, records }
    if (pages >= maxPages) {
      return { status: 'failed', pages, records, reason: 'page_limit' }
    }

    const page = await opts.readRange({
      type: opts.type,
      fromIso: window.fromIso,
      toIso: window.toIso,
      pageToken,
    })
    pages += 1

    if (page.records.length > 0) {
      records += page.records.length
      const accepted = await opts.pushPage(page.records)
      if (!accepted) return { status: 'failed', pages, records, reason: 'push_rejected' }
    }

    const done = page.done || page.nextPageToken === null
    opts.onProgress?.({ pagesDone: pages, recordsDone: records, done })

    if (opts.signal?.aborted) return { status: 'cancelled', pages, records }
    if (done) break
    pageToken = page.nextPageToken ?? undefined
  }

  if (opts.signal?.aborted) return { status: 'cancelled', pages, records }
  await opts.commit(opts.type, window.token)
  return { status: 'committed', pages, records }
}
