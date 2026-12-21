import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ACCOUNT_DELETION_PENDING_MESSAGE,
  AccountDeletionPendingError,
  exchangeGoogleCode,
  requestAccountDeletion,
} from './client'

// The jsdom here has no usable localStorage (the same as tokenStorage.test.ts on the base). An in-memory one stands in.
const memory = new Map<string, string>()
function installStorage() {
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => void memory.set(key, String(value)),
    removeItem: (key: string) => void memory.delete(key),
    clear: () => memory.clear(),
    key: () => null,
    get length() {
      return memory.size
    },
  })
}

function jsonResponse(status: number, body: string): Response {
  return new Response(body, { status, headers: { 'Content-Type': 'application/json' } })
}

describe('sign-in against a pending account', () => {
  beforeEach(() => {
    memory.clear()
    installStorage()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('a 409 with the pending code becomes the typed error, and no tokens are stored', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(409, '{"code":"ACCOUNT_DELETION_PENDING"}')))

    await expect(exchangeGoogleCode({ code: 'c', codeVerifier: 'v', redirectUri: 'r' })).rejects.toBeInstanceOf(
      AccountDeletionPendingError,
    )
    await expect(exchangeGoogleCode({ code: 'c', codeVerifier: 'v', redirectUri: 'r' })).rejects.toThrow(
      ACCOUNT_DELETION_PENDING_MESSAGE,
    )
    expect(memory.size).toBe(0)
  })

  it('a 409 without the code is an ordinary error, not the pending message', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(409, '{"error":"Conflict"}')))

    await expect(exchangeGoogleCode({ code: 'c', codeVerifier: 'v', redirectUri: 'r' })).rejects.not.toBeInstanceOf(
      AccountDeletionPendingError,
    )
  })
})

describe('requesting deletion', () => {
  beforeEach(() => {
    memory.clear()
    installStorage()
    memory.set('nutritrack.accessToken', 'header.payload.signature')
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('sends DELETE with the typed confirmation and resolves on 202', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(202, '{"status":"PENDING","requestedAt":"2026-12-18T00:00:00Z"}'))
    vi.stubGlobal('fetch', fetchMock)

    await expect(requestAccountDeletion()).resolves.toBeUndefined()

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toMatch(/\/api\/users\/me$/)
    expect(init.method).toBe('DELETE')
    expect(JSON.parse(String(init.body))).toEqual({ confirm: 'DELETE' })
  })

  it('throws on any other status, so the flow keeps the user signed in', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(503, '{"error":"unreachable"}')))

    await expect(requestAccountDeletion()).rejects.toThrow()
  })
})
