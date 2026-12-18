import type { HcType } from './healthConnect'
import { withStore, LEASE_STORE } from '../health/healthDb'

/**
 * The cross-context lock: one holder per record type across every JavaScript context of the origin (a
 * second WebView, a second launcher instance, another tab). The in-context FIFO (healthSyncLock.ts) sits
 * on top of it, so the common case inside one context pays no storage latency for each pass.
 *
 * Two implementations:
 * - WebLocks: navigator.locks, when the runtime has it. The browser releases a lock when its holder's
 *   context goes away, so a crashed holder cannot wedge the type and no expiry is needed.
 * - LeaseLock: an IndexedDB lease, for runtimes without Web Locks. The lease is taken in one readwrite
 *   transaction (IndexedDB serializes those), renewed by a heartbeat, and expires after `leaseMs` if its
 *   holder stops renewing. The holder re-checks its lease before each commit (assertHeld), so a holder
 *   that stalled past expiry commits nothing.
 * - MemoryLock: for single-context tests only. It does not coordinate across contexts.
 */

export class LeaseLostError extends Error {
  constructor(type: HcType) {
    super(`lease for ${type} lost; nothing is committed`)
    this.name = 'LeaseLost'
  }
}

export type DurableAcquire = 'granted' | 'timeout' | 'aborted'

export interface DurableLock {
  acquire(type: HcType, opts: { deadline: number; signal?: AbortSignal }): Promise<DurableAcquire>
  release(type: HcType): Promise<void>
  /** Throws LeaseLost unless this context still holds the type. Called before every commit. */
  assertHeld(type: HcType): Promise<void>
}

export interface LeaseConfig {
  leaseMs: number
  heartbeatMs: number
  pollMs: number
}

export const DEFAULT_LEASE: LeaseConfig = { leaseMs: 30_000, heartbeatMs: 10_000, pollMs: 250 }

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

export class WebLocks implements DurableLock {
  private holders = new Map<HcType, () => void>()

  static available(): boolean {
    return typeof navigator !== 'undefined' && 'locks' in navigator
  }

  private name(type: HcType) {
    return `nutritrack-health-sync:${type}`
  }

  acquire(type: HcType, opts: { deadline: number; signal?: AbortSignal }): Promise<DurableAcquire> {
    return new Promise<DurableAcquire>((resolve) => {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), Math.max(0, opts.deadline - Date.now()))
      const onAbort = () => controller.abort()
      opts.signal?.addEventListener('abort', onAbort, { once: true })
      const settle = () => {
        clearTimeout(timer)
        opts.signal?.removeEventListener('abort', onAbort)
      }
      navigator.locks
        .request(this.name(type), { mode: 'exclusive', signal: controller.signal }, () => {
          settle()
          resolve('granted')
          // Hold the lock until release(): the callback's promise is what keeps it.
          return new Promise<void>((done) => this.holders.set(type, done))
        })
        .catch(() => {
          settle()
          resolve(opts.signal?.aborted ? 'aborted' : 'timeout')
        })
    })
  }

  async release(type: HcType) {
    const done = this.holders.get(type)
    this.holders.delete(type)
    done?.()
  }

  async assertHeld(type: HcType) {
    if (!this.holders.has(type)) throw new LeaseLostError(type)
  }
}

export class LeaseLock implements DurableLock {
  private readonly owner = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
  private beats = new Map<HcType, ReturnType<typeof setInterval>>()
  private readonly config: LeaseConfig

  constructor(config: LeaseConfig = DEFAULT_LEASE) {
    this.config = config
  }

  /** One atomic check-and-set. Returns true when this owner holds the lease afterwards. */
  private tryTake(type: HcType): Promise<boolean> {
    return withStore<boolean>(LEASE_STORE, 'readwrite', (store, done) => {
      const now = Date.now()
      const read = store.get(type)
      read.onsuccess = () => {
        const lease = read.result as { owner: string; expiresAt: number } | undefined
        if (!lease || lease.expiresAt <= now || lease.owner === this.owner) {
          store.put({ owner: this.owner, expiresAt: now + this.config.leaseMs }, type)
          done(true)
        } else {
          done(false)
        }
      }
    })
  }

  private renew(type: HcType): Promise<boolean> {
    return withStore<boolean>(LEASE_STORE, 'readwrite', (store, done) => {
      const now = Date.now()
      const read = store.get(type)
      read.onsuccess = () => {
        const lease = read.result as { owner: string; expiresAt: number } | undefined
        if (lease?.owner === this.owner) {
          store.put({ owner: this.owner, expiresAt: now + this.config.leaseMs }, type)
          done(true)
        } else {
          done(false)
        }
      }
    })
  }

  private startHeartbeat(type: HcType) {
    const beat = setInterval(() => {
      void this.renew(type).then((stillOwned) => {
        if (!stillOwned) this.stopHeartbeat(type)
      }, () => this.stopHeartbeat(type))
    }, this.config.heartbeatMs)
    this.beats.set(type, beat)
  }

  private stopHeartbeat(type: HcType) {
    const beat = this.beats.get(type)
    if (beat !== undefined) clearInterval(beat)
    this.beats.delete(type)
  }

  async acquire(type: HcType, opts: { deadline: number; signal?: AbortSignal }): Promise<DurableAcquire> {
    for (;;) {
      if (opts.signal?.aborted) return 'aborted'
      if (await this.tryTake(type)) {
        this.startHeartbeat(type)
        return 'granted'
      }
      if (Date.now() >= opts.deadline) return 'timeout'
      await sleep(this.config.pollMs)
    }
  }

  async release(type: HcType) {
    this.stopHeartbeat(type)
    await withStore<void>(LEASE_STORE, 'readwrite', (store, done) => {
      const read = store.get(type)
      read.onsuccess = () => {
        const lease = read.result as { owner: string } | undefined
        if (lease?.owner === this.owner) store.delete(type)
        done(undefined)
      }
    })
  }

  async assertHeld(type: HcType) {
    const held = await withStore<boolean>(LEASE_STORE, 'readonly', (store, done) => {
      const now = Date.now()
      const read = store.get(type)
      read.onsuccess = () => {
        const lease = read.result as { owner: string; expiresAt: number } | undefined
        done(lease?.owner === this.owner && lease.expiresAt > now)
      }
    })
    if (!held) {
      this.stopHeartbeat(type)
      throw new LeaseLostError(type)
    }
  }

  /** Test hook: simulate a crashed holder. Heartbeats stop and nothing is released. */
  crashForTests() {
    for (const beat of this.beats.values()) clearInterval(beat)
    this.beats.clear()
  }
}

export class MemoryLock implements DurableLock {
  async acquire() {
    return 'granted' as const
  }
  async release() {}
  async assertHeld() {}
}

let current: DurableLock | null = null

/** The durable lock for this context: Web Locks when available, else an IndexedDB lease. */
export function durableLock(): DurableLock {
  if (!current) current = WebLocks.available() ? new WebLocks() : new LeaseLock()
  return current
}

/** Replaces the durable lock for this context. Used by tests and by the runtime if it must. */
export function setDurableLock(lock: DurableLock | null): void {
  current = lock
}

