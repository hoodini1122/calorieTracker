import 'fake-indexeddb/auto'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * A failed pending reset keeps sync closed. Nothing retries it on its own: the user does, from the notice, and only a
 * successful retry opens the gate again.
 */

vi.mock('../platform/healthConnect', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../platform/healthConnect')>()
  return {
    ...actual,
    clearChangeTokens: vi.fn(async () => {}),
    revokeAllPermissions: vi.fn(async () => {}),
  }
})

vi.mock('./syncHealth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./syncHealth')>()
  return { ...actual, waitForInFlightPass: vi.fn(async () => {}), syncHealthIfDue: vi.fn(() => null) }
})

const memory = new Map<string, string>()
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

async function clearStateDb(): Promise<void> {
  const { HEALTH_DB_NAME, STATE_STORE } = await import('./healthDb')
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(HEALTH_DB_NAME, 3)
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STATE_STORE)) request.result.createObjectStore(STATE_STORE)
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  await new Promise<void>((resolve) => {
    const tx = db.transaction(STATE_STORE, 'readwrite')
    tx.objectStore(STATE_STORE).clear()
    tx.oncomplete = () => resolve()
  })
  db.close()
}

beforeEach(async () => {
  vi.resetModules()
  vi.clearAllMocks()
  memory.clear()
  memory.set('nutritrack.accessToken', `h.${btoa(JSON.stringify({ sub: 'user-a' }))}.s`)
  await clearStateDb()
})

async function loadWithAcceptedMarker() {
  const pendingStore = await import('./pendingStore')
  const runtime = await import('./healthSyncRuntime')
  const hc = await import('../platform/healthConnect')
  await pendingStore.setPendingLocalReset('user-a', 'accepted')
  return { runtime, hc }
}

describe('a failed pending reset', () => {
  it('keeps sync closed, and does not retry on its own', async () => {
    const { runtime, hc } = await loadWithAcceptedMarker()
    vi.mocked(hc.clearChangeTokens).mockRejectedValueOnce(new Error('plugin unavailable'))

    expect(await runtime.startPendingLocalResetRecovery()).toBe('failed')
    expect(runtime.pendingResetStatus()).toBe('failed')

    for (let i = 0; i < 3; i += 1) expect(runtime.requestHealthSync({ force: true })).toBeNull()
    expect(hc.clearChangeTokens).toHaveBeenCalledTimes(1)
  })

  it('the notice is shown, and the user’s retry runs the cleanup and opens sync', async () => {
    const { runtime, hc } = await loadWithAcceptedMarker()
    vi.mocked(hc.clearChangeTokens).mockRejectedValueOnce(new Error('plugin unavailable'))
    await runtime.startPendingLocalResetRecovery()

    const { default: PendingResetNotice } = await import('./PendingResetNotice')
    render(<PendingResetNotice />)
    const retry = screen.getByRole('button', { name: /try the cleanup again/i })
    expect(screen.getByText(/clearing this app's data finishes the cleanup/)).toBeInTheDocument()

    fireEvent.click(retry)

    await waitFor(() => expect(runtime.pendingResetStatus()).toBe('finished'))
    expect(hc.clearChangeTokens).toHaveBeenCalledTimes(2)
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
  })

  it('a failed start shows the notice on a page that is not Health, and the retry from there clears it', async () => {
    const pendingStore = await import('./pendingStore')
    const hc = await import('../platform/healthConnect')
    const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
    const { MemoryRouter } = await import('react-router-dom')
    const { default: App } = await import('../App')
    memory.delete('nutritrack.accessToken')
    await pendingStore.setPendingLocalReset('user-a', 'accepted')
    vi.mocked(hc.clearChangeTokens).mockRejectedValueOnce(new Error('plugin unavailable'))

    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={['/privacy']}>
          <App />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    const retry = await screen.findByRole('button', { name: /try the cleanup again/i })
    fireEvent.click(retry)

    await waitFor(() => expect(screen.queryByRole('button', { name: /try the cleanup again/i })).toBeNull())
  })

  it('the notice is absent when nothing failed', async () => {
    const { default: PendingResetNotice } = await import('./PendingResetNotice')
    render(<PendingResetNotice />)
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
