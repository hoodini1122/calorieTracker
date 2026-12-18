import type { HcType } from '../platform/healthConnect'
import type { SyncBatch } from './syncHealth'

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

/** Thrown when durable storage cannot be used. The pass fails explicitly; nothing is committed on a guess. */
export class StorageUnavailable extends Error {
  constructor(message: string) {
    super(`health sync storage unavailable: ${message}`)
    this.name = 'StorageUnavailable'
  }
}

export interface PendingStore {
  load(type: HcType): Promise<PendingState | null>
  save(type: HcType, state: PendingState): Promise<void>
  clear(type: HcType): Promise<void>
  lastSuccessAt(type: HcType): Promise<number | null>
  setLastSuccessAt(type: HcType, ms: number): Promise<void>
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
  async setLastSuccessAt(type: HcType, ms: number) {
    this.put(`${type}:success`, ms)
  }
}

/**
 * IndexedDB-backed durable store. It opens lazily. If IndexedDB is missing or cannot be opened, every
 * call throws StorageUnavailable: the sync does not fall back to memory, because a token committed on
 * the strength of state that was never saved would be a silent loss.
 */
export class IndexedDbPendingStore implements PendingStore {
  private dbPromise: Promise<IDBDatabase> | null = null
  private readonly name: string

  constructor(name = 'nutritrack-health-sync') {
    this.name = name
  }

  private db(): Promise<IDBDatabase> {
    if (!this.dbPromise) {
      this.dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
        if (typeof indexedDB === 'undefined') {
          reject(new StorageUnavailable('indexedDB is not available'))
          return
        }
        const request = indexedDB.open(this.name, 1)
        request.onupgradeneeded = () => request.result.createObjectStore('state')
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(new StorageUnavailable('open failed'))
        request.onblocked = () => reject(new StorageUnavailable('open blocked'))
      }).catch((error) => {
        this.dbPromise = null
        throw error
      })
    }
    return this.dbPromise
  }

  private async run<T>(mode: IDBTransactionMode, op: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const db = await this.db()
    return new Promise<T>((resolve, reject) => {
      const tx = db.transaction('state', mode)
      const request = op(tx.objectStore('state'))
      tx.oncomplete = () => resolve(request.result)
      tx.onerror = () => reject(new StorageUnavailable('transaction failed'))
      tx.onabort = () => reject(new StorageUnavailable('transaction aborted'))
    })
  }

  private async read<T>(key: string): Promise<T | null> {
    const value = await this.run<unknown>('readonly', (s) => s.get(key))
    return value === undefined ? null : (value as T)
  }

  async load(type: HcType) {
    return this.read<PendingState>(`${type}:pending`)
  }
  async save(type: HcType, state: PendingState) {
    await this.run('readwrite', (s) => s.put(state, `${type}:pending`))
  }
  async clear(type: HcType) {
    await this.run('readwrite', (s) => s.delete(`${type}:pending`))
  }
  async lastSuccessAt(type: HcType) {
    return this.read<number>(`${type}:success`)
  }
  async setLastSuccessAt(type: HcType, ms: number) {
    await this.run('readwrite', (s) => s.put(ms, `${type}:success`))
  }
}
