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

/**
 * Every durable health key belongs to one user: `${sub}|${suffix}`. The separator is not a character a type name
 * or a Google id contains, so a namespace is a clean prefix. A namespace is never read by another user's key.
 *
 * This is application-level separation of data on one device. It is not a security boundary against script that already
 * runs in the app, or against a rooted device, which can read the whole origin's storage.
 */
const SEP = '|'
/** Set once the legacy (unnamespaced) keys have been migrated. Its own key, so it is not in any user's namespace. */
export const NAMESPACE_MARKER = 'meta:namespaced'
const SUB_PATTERN = /^[A-Za-z0-9_-]{1,128}$/

/** Refuses a user id that is not a plain token. The error never echoes the id. */
export function assertSub(sub: string): void {
  if (!SUB_PATTERN.test(sub)) throw new Error('health state requires a valid user id')
}

export function namespaceKey(sub: string, suffix: string): string {
  return `${sub}${SEP}${suffix}`
}

/** A key that predates namespacing: no separator, and not the marker. */
export function isLegacyKey(key: string): boolean {
  // Every `meta:` key is device-wide bookkeeping (the migration marker, a pending local reset), never legacy state.
  return !key.startsWith('meta:') && !key.includes(SEP)
}

/**
 * A local reset that was asked for and has not finished: the user's id, written before the reset starts and removed when
 * it completes. It lives in the health database so it survives a closed browser, and the next open finishes the cleanup.
 */
export const PENDING_RESET_KEY = 'meta:pendingReset'

/**
 * `intent`: written before the DELETE request is sent. The server may or may not have accepted it. Nothing is cleared
 * or revoked on this state alone.
 * `accepted`: written when the server answered 202. The local reset is owed, and an open of the app finishes it.
 */
export type PendingResetState = 'intent' | 'accepted'
export interface PendingReset {
  sub: string
  state: PendingResetState
}

export async function setPendingLocalReset(sub: string, state: PendingResetState): Promise<void> {
  assertSub(sub)
  const record: PendingReset = { sub, state }
  await withStore<void>(STATE_STORE, 'readwrite', (store, done) => {
    store.put(record, PENDING_RESET_KEY)
    done(undefined)
  })
}

export async function getPendingLocalReset(): Promise<PendingReset | null> {
  return withStore<PendingReset | null>(STATE_STORE, 'readonly', (store, done) => {
    const request = store.get(PENDING_RESET_KEY)
    request.onsuccess = () => {
      const value = request.result as unknown
      // A marker written before this format was a bare user id, and it was only written after a 202.
      if (typeof value === 'string' && SUB_PATTERN.test(value)) return done({ sub: value, state: 'accepted' })
      if (value && typeof value === 'object') {
        const { sub, state } = value as Partial<PendingReset>
        if (typeof sub === 'string' && SUB_PATTERN.test(sub) && (state === 'intent' || state === 'accepted')) {
          return done({ sub, state })
        }
      }
      done(null)
    }
  })
}

/**
 * True while a deletion on this device has revoked Health Connect access and no permission has been granted since. Device
 * bookkeeping, so it survives a restart and drives the one-sentence explanation on the health screen.
 */
export const REVOKED_BY_DELETION_KEY = 'meta:revokedByDeletion'

export async function setRevokedByDeletionFlag(value: boolean): Promise<void> {
  await withStore<void>(STATE_STORE, 'readwrite', (store, done) => {
    if (value) store.put(true, REVOKED_BY_DELETION_KEY)
    else store.delete(REVOKED_BY_DELETION_KEY)
    done(undefined)
  })
}

export async function getRevokedByDeletionFlag(): Promise<boolean> {
  return withStore<boolean>(STATE_STORE, 'readonly', (store, done) => {
    const request = store.get(REVOKED_BY_DELETION_KEY)
    request.onsuccess = () => done(request.result === true)
  })
}

export async function clearPendingLocalReset(): Promise<void> {
  await withStore<void>(STATE_STORE, 'readwrite', (store, done) => {
    store.delete(PENDING_RESET_KEY)
    done(undefined)
  })
}

export interface MigrationPlan {
  /** Legacy keys to remove. Owed batches, tokens and uploaded maps are discarded; see migrateLegacyState. */
  remove: string[]
  /** The device's legacy erase floor, to be recorded for the user who is signed in, or null. */
  erasedAtFor: number | null
}

/**
 * Plans the one-time migration. Discarded: owed batches, last-success times, uploaded maps and the deferred queue,
 * because their owner cannot be known and a replay under the wrong user would be a data leak. The cost is one
 * backfill, which the server accepts again because record ids are idempotent. Kept: the legacy erase floor, which
 * is recorded for the signed-in user. Attributing a floor to the wrong user only blocks older records, never leaks.
 */
export function planMigration(keys: string[], values: unknown[], sub: string): MigrationPlan {
  const remove: string[] = []
  let legacyErasedAt: number | null = null
  keys.forEach((key, index) => {
    if (!isLegacyKey(key)) return
    if (key === 'erasedAt' && typeof values[index] === 'number') legacyErasedAt = values[index] as number
    remove.push(key)
  })
  const alreadyHasFloor = keys.includes(namespaceKey(sub, 'erasedAt'))
  return { remove, erasedAtFor: alreadyHasFloor ? null : legacyErasedAt }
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
  /** The user's last successful erase, in ms, or null. Per user, so another user's erase does not affect it. */
  erasedAt(): Promise<number | null>
  setErasedAt(ms: number): Promise<void>
  /** Removes every key of this user's namespace and no other user's. */
  clearNamespace(): Promise<void>
}

/**
 * A store over a shared string map. Every value is JSON round-tripped, as a durable store would do, so
 * tests that build a second store over the same backing simulate a restart exactly.
 */
export class MapBackedStore implements PendingStore {
  private readonly backing: Map<string, string>
  private readonly sub: string

  constructor(sub: string, backing: Map<string, string> = new Map()) {
    assertSub(sub)
    this.sub = sub
    this.backing = backing
  }

  private key(suffix: string) {
    return namespaceKey(this.sub, suffix)
  }

  private put(suffix: string, value: unknown | null) {
    const key = this.key(suffix)
    if (value === null) this.backing.delete(key)
    else this.backing.set(key, JSON.stringify(value))
  }

  private get<T>(suffix: string): T | null {
    const raw = this.backing.get(this.key(suffix))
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
  async clearNamespace() {
    const prefix = `${this.sub}${SEP}`
    for (const key of [...this.backing.keys()]) {
      if (key.startsWith(prefix)) this.backing.delete(key)
    }
  }
}

/**
 * Applies the migration to a map-backed store. Idempotent: once the marker is present it does nothing.
 * The IndexedDB version below applies the same plan in one transaction.
 */
export function migrateMapBacking(backing: Map<string, string>, sub: string): void {
  assertSub(sub)
  if (backing.has(NAMESPACE_MARKER)) return
  const keys = [...backing.keys()]
  const values = keys.map((key) => {
    const raw = backing.get(key)
    return raw === undefined ? null : JSON.parse(raw)
  })
  const plan = planMigration(keys, values, sub)
  for (const key of plan.remove) backing.delete(key)
  if (plan.erasedAtFor !== null) backing.set(namespaceKey(sub, 'erasedAt'), JSON.stringify(plan.erasedAtFor))
  backing.set(NAMESPACE_MARKER, JSON.stringify(true))
}

/**
 * IndexedDB-backed durable store, in the health database (healthDb.ts). Every key is in the user's namespace. If
 * IndexedDB is missing or cannot be opened, every call rejects with StorageUnavailable: nothing falls back to memory,
 * because a token committed on the strength of state that was never saved would be a silent loss.
 */
export class IndexedDbPendingStore implements PendingStore {
  private readonly sub: string

  constructor(sub: string) {
    assertSub(sub)
    this.sub = sub
  }

  private key(suffix: string) {
    return namespaceKey(this.sub, suffix)
  }

  private async read<T>(suffix: string): Promise<T | null> {
    return withStore<T | null>(STATE_STORE, 'readonly', (store, done) => {
      const request = store.get(this.key(suffix))
      request.onsuccess = () => done(request.result === undefined ? null : (request.result as T))
    })
  }

  private async write(suffix: string, value: unknown | null): Promise<void> {
    await withStore<void>(STATE_STORE, 'readwrite', (store, done) => {
      if (value === null) store.delete(this.key(suffix))
      else store.put(value, this.key(suffix))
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
  async clearNamespace() {
    // One range delete: every key from `${sub}|` up to the next prefix, and nothing of any other user.
    const prefix = `${this.sub}${SEP}`
    await withStore<void>(STATE_STORE, 'readwrite', (store, done) => {
      store.delete(IDBKeyRange.bound(prefix, `${prefix}￿`))
      done(undefined)
    })
  }
}

/**
 * The one-time migration for an IndexedDB store, in a single read-write transaction: the plan is computed from the
 * current keys and values, then applied. A second call finds the marker and does nothing.
 */
export async function migrateIndexedDbToNamespace(sub: string): Promise<void> {
  assertSub(sub)
  await withStore<void>(STATE_STORE, 'readwrite', (store, done) => {
    const keysRequest = store.getAllKeys()
    const valuesRequest = store.getAll()
    let ready = 0
    const apply = () => {
      ready += 1
      if (ready < 2) return
      const keys = (keysRequest.result as IDBValidKey[]).map(String)
      if (keys.includes(NAMESPACE_MARKER)) {
        done(undefined)
        return
      }
      const plan = planMigration(keys, valuesRequest.result as unknown[], sub)
      for (const key of plan.remove) store.delete(key)
      if (plan.erasedAtFor !== null) store.put(plan.erasedAtFor, namespaceKey(sub, 'erasedAt'))
      store.put(true, NAMESPACE_MARKER)
      done(undefined)
    }
    keysRequest.onsuccess = apply
    valuesRequest.onsuccess = apply
  })
}
