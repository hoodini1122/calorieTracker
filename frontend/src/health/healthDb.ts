/**
 * The one IndexedDB database for health sync: pending state ('state') and the cross-context lease
 * ('leases'). Shared by every context of the origin, so a second WebView sees the same state and leases.
 * If IndexedDB is missing or cannot be opened, the open rejects with StorageUnavailable and nothing
 * falls back to memory.
 */
export class StorageUnavailable extends Error {
  constructor(message: string) {
    super(`health sync storage unavailable: ${message}`)
    this.name = 'StorageUnavailable'
  }
}

export const HEALTH_DB_NAME = 'nutritrack-health-sync'
const HEALTH_DB_VERSION = 2
export const STATE_STORE = 'state'
export const LEASE_STORE = 'leases'

let opened: Promise<IDBDatabase> | null = null

export function openHealthDb(): Promise<IDBDatabase> {
  if (!opened) {
    opened = new Promise<IDBDatabase>((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        reject(new StorageUnavailable('indexedDB is not available'))
        return
      }
      const request = indexedDB.open(HEALTH_DB_NAME, HEALTH_DB_VERSION)
      request.onupgradeneeded = () => {
        const db = request.result
        if (!db.objectStoreNames.contains(STATE_STORE)) db.createObjectStore(STATE_STORE)
        if (!db.objectStoreNames.contains(LEASE_STORE)) db.createObjectStore(LEASE_STORE)
      }
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(new StorageUnavailable('open failed'))
      request.onblocked = () => reject(new StorageUnavailable('open blocked'))
    }).catch((error) => {
      opened = null
      throw error
    })
  }
  return opened
}

/** Runs one transaction and resolves with what the callback's requests produced. */
export async function withStore<T>(
  storeName: string,
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore, done: (value: T) => void) => void,
): Promise<T> {
  const db = await openHealthDb()
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(storeName, mode)
    let result!: T
    run(tx.objectStore(storeName), (value) => {
      result = value
    })
    tx.oncomplete = () => resolve(result)
    tx.onerror = () => reject(new StorageUnavailable('transaction failed'))
    tx.onabort = () => reject(new StorageUnavailable('transaction aborted'))
  })
}
