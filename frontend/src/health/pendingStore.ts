import type { HcType } from '../platform/healthConnect'
import type { SyncBatch } from './syncHealth'

/**
 * What one type's sync is still owed, kept across app restarts. Written before each network call and
 * cleared only when the pass commits, so a crash replays the same batches with the same totalsReadAt.
 */
export interface PendingState {
  /** Batches not yet accepted, in order. Each keeps its batchId and its original totalsReadAt. */
  batches: SyncBatch[]
  /** The uncommitted cursor the pass continues from; committed only when the whole pass is accepted. */
  cursor: string | null
  /** True while a pass is open (its totals batch was created and the pass is not finished). */
  passOpen: boolean
}

export interface PendingStore {
  load(type: HcType): PendingState | null
  save(type: HcType, state: PendingState): void
  clear(type: HcType): void
  lastSuccessAt(type: HcType): number | null
  setLastSuccessAt(type: HcType, ms: number): void
}

/** In-memory store, for tests and as the fallback when storage is unavailable. */
export class MemoryPendingStore implements PendingStore {
  private pending = new Map<HcType, PendingState>()
  private success = new Map<HcType, number>()

  load(type: HcType) {
    return this.pending.get(type) ?? null
  }
  save(type: HcType, state: PendingState) {
    this.pending.set(type, state)
  }
  clear(type: HcType) {
    this.pending.delete(type)
  }
  lastSuccessAt(type: HcType) {
    return this.success.get(type) ?? null
  }
  setLastSuccessAt(type: HcType, ms: number) {
    this.success.set(type, ms)
  }
}

const KEY = 'nutritrack.healthSync.v1'

/**
 * localStorage-backed store. Every read and write is guarded: when storage is missing, full or blocked,
 * the store falls back to memory for that call, so a sync still runs (it just cannot resume after a
 * restart).
 */
export class LocalPendingStore implements PendingStore {
  private memory = new MemoryPendingStore()

  private read(): Record<string, { pending?: PendingState; lastSuccessAt?: number }> {
    try {
      const raw = globalThis.localStorage?.getItem(KEY)
      return raw ? JSON.parse(raw) : {}
    } catch {
      return {}
    }
  }

  private write(data: Record<string, unknown>): void {
    try {
      globalThis.localStorage?.setItem(KEY, JSON.stringify(data))
    } catch {
      // Storage unavailable: memory keeps the state for this session.
    }
  }

  load(type: HcType) {
    return this.read()[type]?.pending ?? this.memory.load(type)
  }

  save(type: HcType, state: PendingState) {
    this.memory.save(type, state)
    const data = this.read()
    data[type] = { ...data[type], pending: state }
    this.write(data)
  }

  clear(type: HcType) {
    this.memory.clear(type)
    const data = this.read()
    if (data[type]) {
      delete data[type].pending
      this.write(data)
    }
  }

  lastSuccessAt(type: HcType) {
    return this.read()[type]?.lastSuccessAt ?? this.memory.lastSuccessAt(type)
  }

  setLastSuccessAt(type: HcType, ms: number) {
    this.memory.setLastSuccessAt(type, ms)
    const data = this.read()
    data[type] = { ...data[type], lastSuccessAt: ms }
    this.write(data)
  }
}
