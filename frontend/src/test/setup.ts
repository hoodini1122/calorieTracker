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


// Web Locks for every unit test. jsdom has no navigator.locks, so an in-memory LockManager stands in. It
// keeps Web Locks semantics: exclusive mode, FIFO queueing, release when the callback settles, AbortSignal
// cancelling a pending request. Module instances that share it act like contexts sharing the origin.
import { installFakeLockManager } from './fakeLockManager'
installFakeLockManager()
