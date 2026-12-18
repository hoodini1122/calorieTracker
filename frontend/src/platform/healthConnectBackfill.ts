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
 * 5. Serialized per record type. While a run for a type is in flight, a second run for that type is
 *    refused with BUSY and does nothing: no read, no push, no commit. Queuing was rejected on purpose.
 *    A queued run would have read its cursor before the in-flight run committed, and would then
 *    commit a token that rolls the committed position back. The caller re-reads the committed token
 *    and tries again. Different types run independently.
 *
 * Limit: AbortSignal is checked between page reads and between pushes and commits. A native read that
 * is already in flight cannot be interrupted from here, so cancellation stops the next step, not the
 * wait. Aborting inside a native call needs plugin work, which M5 owns if the wait matters. Either way,
 * an aborted run commits nothing.
 */

/** Hard cap on pages per backfill. At 100 heart-rate records per page this is 50,000 records. */
export const MAX_BACKFILL_PAGES = 500

/** Returned instead of running when another run for the same type is in flight. */
export const BUSY = 'busy' as const

const typesInFlight = new Set<HcType>()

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

/**
 * Runs one exclusive task per record type. Returns BUSY without running the task when the type
 * already has a task in flight. The slot is released in all cases, including errors and aborts.
 */
export async function runExclusive<T>(type: HcType, task: () => Promise<T>): Promise<T | typeof BUSY> {
  if (typesInFlight.has(type)) return BUSY
  typesInFlight.add(type)
  try {
    return await task()
  } finally {
    typesInFlight.delete(type)
  }
}

/** Backfills one window and commits its token only when every page was accepted. */
export async function backfillWindow(opts: BackfillOptions): Promise<BackfillResult> {
  return runExclusive(opts.type, () => runBackfill(opts)).then((result) =>
    result === BUSY ? { status: BUSY } : result,
  )
}

async function runBackfill(opts: BackfillOptions): Promise<BackfillResult> {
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
