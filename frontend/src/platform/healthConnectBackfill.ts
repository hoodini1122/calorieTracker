import type { HcRangePage, HcType, HcUpsert } from './healthConnect'

/**
 * Backfill protocol for one type and one window (plan §4.3 resume rule). It is the rule the plugin
 * cannot enforce, so it lives here and M5's sync code must call it rather than reimplement it:
 *
 * 1. Pages are read one bounded call at a time, from the first page to done.
 * 2. Each page is pushed before the next is read. A rejected push stops the backfill.
 * 3. The change token is committed only after every page of the window was accepted. A cancelled,
 *    rejected or over-long backfill commits nothing, so the next sync backfills again. Pages already
 *    pushed are harmless: the server dedupes by record id.
 * 4. The page count is hard-capped, so a runaway window cannot loop forever.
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

export interface BackfillOptions {
  type: HcType
  fromIso: string
  toIso: string
  /** The token returned with backfillRequired=true. Committed only after the whole window. */
  token: string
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
}

export async function backfillWindow(opts: BackfillOptions): Promise<BackfillResult> {
  const maxPages = opts.maxPages ?? MAX_BACKFILL_PAGES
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

  await opts.commit(opts.type, opts.token)
  return { status: 'committed', pages, records }
}
