import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'

afterEach(() => {
  cleanup()
})

Object.defineProperty(window, 'crypto', {
  value: {
    getRandomValues: (arr: Uint8Array) => {
      for (let i = 0; i < arr.length; i += 1) arr[i] = i % 255
      return arr
    },
    subtle: {
      digest: async () => new Uint8Array(32).buffer,
    },
  },
})

// Node 25+ defines an experimental global localStorage and sessionStorage. Without --localstorage-file they
// are undefined and shadow jsdom's storage, so the tests failed on Node 26 and passed on the Node 22 that CI
// pins. Install a Web Storage implementation in memory, so the storage is the same on every Node version.
class MemoryStorage implements Storage {
  private items = new Map<string, string>()
  get length() {
    return this.items.size
  }
  key(index: number) {
    return Array.from(this.items.keys())[index] ?? null
  }
  getItem(key: string) {
    return this.items.get(key) ?? null
  }
  setItem(key: string, value: string) {
    this.items.set(key, String(value))
  }
  removeItem(key: string) {
    this.items.delete(key)
  }
  clear() {
    this.items.clear()
  }
}
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: new MemoryStorage() })
Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: new MemoryStorage() })
