import { render, act } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import HealthSyncOnResume from './HealthSyncOnResume'
import * as native from '../platform/native'
import * as auth from '../auth/tokenStorage'
import * as runtime from './healthSyncRuntime'
import { MIN_PASS_INTERVAL_MS } from './syncHealth'

vi.mock('../platform/native', () => ({ isNativePlatform: vi.fn() }))
vi.mock('../auth/tokenStorage', () => ({ isLoggedIn: vi.fn() }))
vi.mock('./healthSyncRuntime', () => ({ requestHealthSync: vi.fn() }))

function renderHost(queryClient = new QueryClient()) {
  return {
    queryClient,
    ...render(
      <QueryClientProvider client={queryClient}>
        <HealthSyncOnResume />
      </QueryClientProvider>,
    ),
  }
}

beforeEach(() => {
  vi.useFakeTimers()
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
  vi.mocked(native.isNativePlatform).mockReturnValue(true)
  vi.mocked(auth.isLoggedIn).mockReturnValue(true)
  vi.mocked(runtime.requestHealthSync).mockReturnValue(null)
})

afterEach(() => {
  vi.useRealTimers()
  vi.clearAllMocks()
})

describe('HealthSyncOnResume', () => {
  it('runs on mount and every 30s while native, logged in, and visible, and stops on unmount', () => {
    const { unmount } = renderHost()

    expect(runtime.requestHealthSync).toHaveBeenCalledTimes(1)
    expect(runtime.requestHealthSync).toHaveBeenLastCalledWith({ force: false })

    act(() => {
      vi.advanceTimersByTime(MIN_PASS_INTERVAL_MS - 1)
    })
    expect(runtime.requestHealthSync).toHaveBeenCalledTimes(1)

    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(runtime.requestHealthSync).toHaveBeenCalledTimes(2)

    act(() => {
      vi.advanceTimersByTime(MIN_PASS_INTERVAL_MS)
    })
    expect(runtime.requestHealthSync).toHaveBeenCalledTimes(3)

    unmount()
    act(() => {
      vi.advanceTimersByTime(MIN_PASS_INTERVAL_MS * 3)
    })
    expect(runtime.requestHealthSync).toHaveBeenCalledTimes(3)
  })

  it('skips interval ticks while hidden and syncs again when visible', () => {
    renderHost()
    expect(runtime.requestHealthSync).toHaveBeenCalledTimes(1)

    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
    act(() => {
      vi.advanceTimersByTime(MIN_PASS_INTERVAL_MS * 2)
    })
    expect(runtime.requestHealthSync).toHaveBeenCalledTimes(1)

    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(runtime.requestHealthSync).toHaveBeenCalledTimes(2)
  })

  it('does nothing on web or when logged out', () => {
    vi.mocked(native.isNativePlatform).mockReturnValue(false)
    const web = renderHost()
    act(() => {
      vi.advanceTimersByTime(MIN_PASS_INTERVAL_MS * 2)
    })
    expect(runtime.requestHealthSync).not.toHaveBeenCalled()
    web.unmount()

    vi.mocked(native.isNativePlatform).mockReturnValue(true)
    vi.mocked(auth.isLoggedIn).mockReturnValue(false)
    renderHost()
    act(() => {
      vi.advanceTimersByTime(MIN_PASS_INTERVAL_MS * 2)
    })
    expect(runtime.requestHealthSync).not.toHaveBeenCalled()
  })

  it('invalidates health queries after a sync pass resolves', async () => {
    const queryClient = new QueryClient()
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries')
    vi.mocked(runtime.requestHealthSync).mockResolvedValue({
      availability: 'available',
      runtime: 'ok',
      types: {},
    })

    renderHost(queryClient)
    await act(async () => {
      await Promise.resolve()
    })

    expect(invalidateSpy).toHaveBeenCalledTimes(1)
  })
})
