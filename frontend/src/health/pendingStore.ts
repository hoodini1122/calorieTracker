import type { HcType } from '../platform/healthConnect'
import type { StaleClaim, SyncBatch } from './syncHealth'
import type { UploadedMap } from './uploadedRecords'
import { STATE_STORE, withStore } from './healthDb'

export { StorageUnavailable } from './healthDb'

/**
 * What one type's sync still owes, kept durably so a restart resumes instead of recomputing.
 *
 * - `batches` / `cursor` / `passOpen`: the incremental pass. Owed batches flush first, then the
 *   uncommitted cursor advances. The token is committed only after the whole pass is accepted.
 * - `backfill`: a backfill in progress. It holds the token and window taken at its start, the next
 *   page token, and the owed batches of the current page. Each accepted request is removed from `owed`
 *   and the state is saved, so a failure resumes at the failed request, not at the start of the page.
 *
 * Every batch is saved before it is uploaded, with its batchId and payload, so a replay after a crash
 * sends the same bytes and the server's idempotence on record ids makes the replay safe.
 */
export interface BackfillState {
  token: string
  fromIso: string
  toIso: string
  /** Null until the first page is read; then the next page's token, or null when the last page is read. */
  nextPageToken: string | null
  started: boolean
  pagesDone: number
  /** Batches of the current page that are not yet accepted, in order. */
  owed: SyncBatch[]
  /** Ids Health Connect reported for the window so far (the resync sweep removes uploaded ids it did not see). */
  seen: string[]
}

export interface PendingState {
  batches: SyncBatch[]
  cursor: string | null
  passOpen: boolean
  backfill: BackfillState | null
}

/** A fresh empty state. Never share one object: its arrays are mutated as work is done. */
export function emptyPending(): PendingState {
  return { batches: [], cursor: null, passOpen: false, backfill: null }
}

export interface PendingStore {
  load(type: HcType): Promise<PendingState | null>
  save(type: HcType, state: PendingState): Promise<void>
  clear(type: HcType): Promise<void>
  lastSuccessAt(type: HcType): Promise<number | null>
  setLastSuccessAt(type: HcType, ms: number): Promise<void>
  clearLastSuccess(type: HcType): Promise<void>
  /** Records this app uploaded for the type, with the lastModified it sent. */
  uploaded(type: HcType): Promise<UploadedMap>
  saveUploaded(type: HcType, map: UploadedMap): Promise<void>
  /**
   * Removals the resync sweep could not send in one batch, kept durably until the server accepts them. The
   * queue is drained on later passes; it is not tied to any window, because each claim is exact.
   */
  deferred(type: HcType): Promise<StaleClaim[]>
  saveDeferred(type: HcType, claims: StaleClaim[]): Promise<void>
  /** The device's last successful erase, in ms, or null. Device-wide, not per type. */
  erasedAt(): Promise<number | null>
  setErasedAt(ms: number): Promise<void>
}

/**
 * A store over a shared string map. Every value is JSON round-tripped, as a durable store would do, so
 * tests that build a second store over the same backing simulate a restart exactly.
 */
export class MapBackedStore implements PendingStore {
  private readonly backing: Map<string, string>

  constructor(backing: Map<string, string> = new Map()) {
    this.backing = backing
  }

  private put(key: string, value: unknown | null) {
    if (value === null) this.backing.delete(key)
    else this.backing.set(key, JSON.stringify(value))
  }

  private get<T>(key: string): T | null {
    const raw = this.backing.get(key)
    return raw === undefined ? null : (JSON.parse(raw) as T)
  }

  async load(type: HcType) {
    return this.get<PendingState>(`${type}:pending`)
  }
  async save(type: HcType, state: PendingState) {
    this.put(`${type}:pending`, state)
  }
  async clear(type: HcType) {
    this.put(`${type}:pending`, null)
  }
  async lastSuccessAt(type: HcType) {
    return this.get<number>(`${type}:success`)
  }
  async uploaded(type: HcType) {
    return this.get<UploadedMap>(`${type}:uploaded`) ?? {}
  }
  async saveUploaded(type: HcType, map: UploadedMap) {
    this.put(`${type}:uploaded`, map)
  }
  async deferred(type: HcType) {
    return this.get<StaleClaim[]>(`${type}:deferred`) ?? []
  }
  async saveDeferred(type: HcType, claims: StaleClaim[]) {
    this.put(`${type}:deferred`, claims)
  }
  async erasedAt() {
    return this.get<number>('erasedAt')
  }
  async setErasedAt(ms: number) {
    this.put('erasedAt', ms)
  }
  async setLastSuccessAt(type: HcType, ms: number) {
    this.put(`${type}:success`, ms)
  }
  async clearLastSuccess(type: HcType) {
    this.put(`${type}:success`, null)
  }
}

/**
 * IndexedDB-backed durable store, in the health database (healthDb.ts). If IndexedDB is missing or cannot
 * be opened, every call rejects with StorageUnavailable: nothing falls back to memory, because a token
 * committed on the strength of state that was never saved would be a silent loss.
 */
export class IndexedDbPendingStore implements PendingStore {
  private async read<T>(key: string): Promise<T | null> {
    return withStore<T | null>(STATE_STORE, 'readonly', (store, done) => {
      const request = store.get(key)
      request.onsuccess = () => done(request.result === undefined ? null : (request.result as T))
    })
  }

  private async write(key: string, value: unknown | null): Promise<void> {
    await withStore<void>(STATE_STORE, 'readwrite', (store, done) => {
      if (value === null) store.delete(key)
      else store.put(value, key)
      done(undefined)
    })
  }

  async load(type: HcType) {
    return this.read<PendingState>(`${type}:pending`)
  }
  async save(type: HcType, state: PendingState) {
    await this.write(`${type}:pending`, state)
  }
  async clear(type: HcType) {
    await this.write(`${type}:pending`, null)
  }
  async lastSuccessAt(type: HcType) {
    return this.read<number>(`${type}:success`)
  }
  async uploaded(type: HcType) {
    return (await this.read<UploadedMap>(`${type}:uploaded`)) ?? {}
  }
  async saveUploaded(type: HcType, map: UploadedMap) {
    await this.write(`${type}:uploaded`, map)
  }
  async deferred(type: HcType) {
    return (await this.read<StaleClaim[]>(`${type}:deferred`)) ?? []
  }
  async saveDeferred(type: HcType, claims: StaleClaim[]) {
    await this.write(`${type}:deferred`, claims)
  }
  async erasedAt() {
    return this.read<number>('erasedAt')
  }
  async setErasedAt(ms: number) {
    await this.write('erasedAt', ms)
  }
  async setLastSuccessAt(type: HcType, ms: number) {
    await this.write(`${type}:success`, ms)
  }
  async clearLastSuccess(type: HcType) {
    await this.write(`${type}:success`, null)
  }
}
