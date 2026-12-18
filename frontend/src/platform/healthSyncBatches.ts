import type { HcType, HcUpsert } from './healthConnect'

/**
 * Request packing for one sync (plan §4.3 caps). Pure functions: M5's sync driver uses them, and
 * they carry no native or network code.
 *
 * - A request holds at most SAMPLE_BUDGET samples and RECORD_BUDGET records. Records are never
 *   split, and their order is kept. Each record is upserted whole, so a request can be retried.
 * - A single record with more samples than SAMPLE_BUDGET cannot be packed. The Kotlin mapper
 *   downsamples heart-rate envelopes to the budget first, so this throws only on a contract bug.
 * - The change token is committed only after every request in the page was accepted. One rejected
 *   request means no commit, and the whole page is sent again next time.
 */

export const SAMPLE_BUDGET = 20_000
export const RECORD_BUDGET = 1_000

export function packRequests(
  records: HcUpsert[],
  sampleBudget: number = SAMPLE_BUDGET,
  recordBudget: number = RECORD_BUDGET,
): HcUpsert[][] {
  const requests: HcUpsert[][] = []
  let current: HcUpsert[] = []
  let currentSamples = 0

  for (const record of records) {
    const samples = record.samples?.length ?? 0
    if (samples > sampleBudget) {
      throw new Error(`record ${record.id} has ${samples} samples, over the ${sampleBudget} budget`)
    }
    const full = current.length >= recordBudget || currentSamples + samples > sampleBudget
    if (full && current.length > 0) {
      requests.push(current)
      current = []
      currentSamples = 0
    }
    current.push(record)
    currentSamples += samples
  }
  if (current.length > 0) requests.push(current)
  return requests
}

export type SyncPageResult =
  | { status: 'committed'; requests: number }
  | { status: 'failed'; requestsAccepted: number }

/**
 * Sends the requests of one page in order and commits the page's token only after the last one was
 * accepted. A rejected request stops the page and commits nothing.
 */
export async function pushPageThenCommit(opts: {
  type: HcType
  token: string
  records: HcUpsert[]
  pushRequest: (records: HcUpsert[]) => Promise<boolean>
  commit: (type: HcType, token: string) => Promise<void>
}): Promise<SyncPageResult> {
  const requests = packRequests(opts.records)
  let accepted = 0
  for (const request of requests) {
    if (!(await opts.pushRequest(request))) {
      return { status: 'failed', requestsAccepted: accepted }
    }
    accepted += 1
  }
  await opts.commit(opts.type, opts.token)
  return { status: 'committed', requests: requests.length }
}
