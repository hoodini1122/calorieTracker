import type { HcRangePage, HcType, HcUpsert } from './healthConnect'
import { BUSY, withTypeLock } from './healthSyncLock'

/**
 * Backfill protocol for one type and one window (plan §4.3 resume rule). M5's sync code calls this
 * rather than reimplementing it:
 *
 * 1. Serialized per record type through withTypeLock (see healthSyncLock.ts). Every token read and
 *    commit happens inside the slot, so a run cannot commit a token behind another run's commit.
 * 2. readToken is called inside the slot. It returns the fresh token from readChanges with
 *    backfillRequired. Calling it outside the slot would be the stale-token race.
 * 3. Pages are read one bounded call at a time, from the first page to done. Each page is pushed
 *    before the next is read. A rejected push stops the backfill.
 * 4. The token is committed only after every page of the window was accepted. A cancelled, rejected
 *    or over-long backfill commits nothing, so the next sync backfills again. Pages already pushed
 *    are harmless: the server dedupes by record id.
 * 5. The page count is hard-capped, so a runaway window cannot loop forever.
 * 6. BUSY: when another run for this type does not free the slot within the lock timeout, the call
 *    returns BUSY with no side effects. The lock policy is documented in healthSyncLock.ts.
 *
 * Limit: AbortSignal is checked between page reads, pushes and the commit. A native read that is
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

export interface BackfillOptions {
  type: HcType
  fromIso: string
  toIso: string
  /** Returns the fresh backfill token (readChanges with backfillRequired). Called inside the slot. */
  readToken: () => Promise<string>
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
  onProgress?: (progress: BackfillProgress) => void
  maxPages?: number
  lockTimeoutMs?: number
}

/** Backfills one window and commits its token only when every page was accepted. */
export async function backfillWindow(opts: BackfillOptions): Promise<BackfillResult> {
  const result = await withTypeLock(opts.type, () => runBackfill(opts), opts.lockTimeoutMs)
  return result === BUSY ? { status: BUSY } : result
}

async function runBackfill(opts: BackfillOptions): Promise<BackfillResult> {
  const maxPages = opts.maxPages ?? MAX_BACKFILL_PAGES
  const token = await opts.readToken()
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
      fromIso: opts.fromIso,
      toIso: opts.toIso,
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
  await opts.commit(opts.type, token)
  return { status: 'committed', pages, records }
}
