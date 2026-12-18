import type { HcChangesPage, HcType, HcUpsert } from './healthConnect'
import { packRequests } from './healthSyncBatches'
import { BUSY, CANCELLED, UNSUPPORTED, withTypeLock } from './healthSyncLock'

/**
 * Incremental sync for one type: pages of changes from the committed cursor, serialized with backfill
 * through withTypeLock. Every read of the cursor and every commit happens inside the slot.
 *
 * - The first page reads from the committed token (fromToken omitted). Later pages in the same sync
 *   continue from the previous page's nextToken.
 * - A page's records and deletions are pushed in packed requests (healthSyncBatches.ts). The page's
 *   token is committed only after all of its requests were accepted. A later page that fails leaves
 *   earlier committed pages in place: their tokens cover only accepted changes, so nothing is skipped.
 * - backfillRequired means there is no usable cursor. Nothing is pushed or committed, and the token is
 *   returned for the caller to run backfillWindow with (healthConnectBackfill.ts).
 * - BUSY and the abort limit are as in healthSyncLock.ts and healthConnectBackfill.ts.
 */

/** Hard cap on pages per sync call; the next call continues from the committed token. */
export const MAX_INCREMENTAL_PAGES = 200

export type IncrementalResult =
  | { status: 'committed'; pages: number; records: number; deletions: number }
  | { status: 'backfill_required'; token: string }
  | { status: 'failed'; pages: number; reason: 'push_rejected' | 'page_limit' }
  | { status: 'cancelled'; pages: number }
  | { status: typeof BUSY }
  | { status: 'unsupported' }

export interface IncrementalOptions {
  type: HcType
  readChanges: (type: HcType, fromToken?: string) => Promise<HcChangesPage>
  /** Sends one request; resolves true only when the server accepted it (2xx). */
  pushRequest: (records: HcUpsert[], deletions: string[]) => Promise<boolean>
  commit: (type: HcType, token: string) => Promise<void>
  signal?: AbortSignal
  onQueued?: (position: number) => void
  maxPages?: number
  lockTimeoutMs?: number
}

export async function syncIncremental(opts: IncrementalOptions): Promise<IncrementalResult> {
  const result = await withTypeLock(opts.type, () => runIncremental(opts), {
    timeoutMs: opts.lockTimeoutMs,
    signal: opts.signal,
    onQueued: opts.onQueued,
  })
  if (result === BUSY) return { status: BUSY }
  if (result === CANCELLED) return { status: 'cancelled', pages: 0 }
  if (result === UNSUPPORTED) return { status: 'unsupported' }
  return result
}

async function runIncremental(opts: IncrementalOptions): Promise<IncrementalResult> {
  const maxPages = opts.maxPages ?? MAX_INCREMENTAL_PAGES
  let pages = 0
  let records = 0
  let deletions = 0
  let cursor: string | undefined

  for (;;) {
    if (opts.signal?.aborted) return { status: 'cancelled', pages }
    if (pages >= maxPages) return { status: 'failed', pages, reason: 'page_limit' }

    const page = await opts.readChanges(opts.type, cursor)
    if (page.backfillRequired) return { status: 'backfill_required', token: page.nextToken ?? '' }

    for (const request of packRequests(page.upserts)) {
      if (!(await opts.pushRequest(request, []))) {
        return { status: 'failed', pages, reason: 'push_rejected' }
      }
      records += request.length
    }
    if (page.deletions.length > 0) {
      if (!(await opts.pushRequest([], page.deletions))) {
        return { status: 'failed', pages, reason: 'push_rejected' }
      }
      deletions += page.deletions.length
    }

    if (page.nextToken !== null) {
      if (opts.signal?.aborted) return { status: 'cancelled', pages }
      await opts.commit(opts.type, page.nextToken)
    }
    pages += 1

    if (!page.hasMore || page.nextToken === null) {
      return { status: 'committed', pages, records, deletions }
    }
    cursor = page.nextToken
  }
}
