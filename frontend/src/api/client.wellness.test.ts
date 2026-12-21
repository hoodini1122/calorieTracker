import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

function createMemoryStorage(): Storage {
  const data = new Map<string, string>()
  return {
    get length() {
      return data.size
    },
    clear() {
      data.clear()
    },
    getItem(key: string) {
      return data.get(key) ?? null
    },
    key(index: number) {
      return [...data.keys()][index] ?? null
    },
    removeItem(key: string) {
      data.delete(key)
    },
    setItem(key: string, value: string) {
      data.set(key, value)
    },
  }
}

describe('wellness API client', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage())
  })

  afterEach(async () => {
    const { clearTokens } = await import('../auth/tokenStorage')
    await clearTokens()
    vi.unstubAllGlobals()
    vi.resetModules()
    vi.restoreAllMocks()
  })

  it('fetches wellness summary with date query param and auth header', async () => {
    const { saveTokens } = await import('../auth/tokenStorage')
    await saveTokens({
      accessToken: 'access',
      refreshToken: 'refresh',
      tokenType: 'Bearer',
      expiresIn: 900,
    })

    const payload = {
      date: '2026-07-22',
      targets: { steps: 10000, activeMinutes: 45, sleepMin: 480 },
      sleep: null,
      activity: { activityId: 'a1', steps: 8400, activeMinutes: 40 },
      mood: null,
    }
    const fetchSpy = vi.fn().mockResolvedValue(new Response(JSON.stringify(payload), { status: 200 }))
    vi.stubGlobal('fetch', fetchSpy)
    vi.stubEnv('VITE_API_BASE_URL', '')

    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({
      timeZone: 'Europe/Amsterdam',
    } as Intl.ResolvedDateTimeFormatOptions)

    const { fetchWellnessSummary } = await import('./client')
    const result = await fetchWellnessSummary('2026-07-22')

    expect(result).toEqual(payload)
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/diary/wellness/summary?date=2026-07-22&zone=Europe%2FAmsterdam',
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer access' }),
      }),
    )
  })

  it('posts sleep log and returns created SleepLog', async () => {
    const { saveTokens } = await import('../auth/tokenStorage')
    await saveTokens({
      accessToken: 'access',
      refreshToken: 'refresh',
      tokenType: 'Bearer',
      expiresIn: 900,
    })

    const created = {
      id: 's1',
      startedAt: '2026-07-21T23:15:00.000Z',
      endedAt: '2026-07-22T07:00:00.000Z',
      durationMin: 465,
      qualityScore: 84,
      note: 'Slept well',
      date: '2026-07-22',
      createdAt: '2026-07-22T07:05:00.000Z',
    }
    const fetchSpy = vi.fn().mockResolvedValue(new Response(JSON.stringify(created), { status: 201 }))
    vi.stubGlobal('fetch', fetchSpy)
    vi.stubEnv('VITE_API_BASE_URL', '')

    const { logSleep } = await import('./client')
    const result = await logSleep({
      startedAt: '2026-07-21T23:15:00.000Z',
      endedAt: '2026-07-22T07:00:00.000Z',
      qualityScore: 84,
      note: 'Slept well',
    })

    expect(result).toEqual(created)
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/diary/sleep',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          Authorization: 'Bearer access',
          'Content-Type': 'application/json',
        }),
        body: JSON.stringify({
          startedAt: '2026-07-21T23:15:00.000Z',
          endedAt: '2026-07-22T07:00:00.000Z',
          qualityScore: 84,
          note: 'Slept well',
        }),
      }),
    )
  })

  it('posts activity and mood and handles DELETE 204', async () => {
    const { saveTokens } = await import('../auth/tokenStorage')
    await saveTokens({
      accessToken: 'access',
      refreshToken: 'refresh',
      tokenType: 'Bearer',
      expiresIn: 900,
    })

    const fetchSpy = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: 'a1',
            steps: 5000,
            activeMinutes: 30,
            date: '2026-07-22',
            loggedAt: '2026-07-22T12:00:00Z',
            createdAt: '2026-07-22T12:00:00Z',
          }),
          { status: 201 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: 'm1',
            score: 4,
            label: 'Good',
            date: '2026-07-22',
            loggedAt: '2026-07-22T12:00:00Z',
            createdAt: '2026-07-22T12:00:00Z',
          }),
          { status: 201 },
        ),
      )
      .mockResolvedValueOnce(new Response(null, { status: 204 }))

    vi.stubGlobal('fetch', fetchSpy)
    vi.stubEnv('VITE_API_BASE_URL', '')

    const { logActivity, logMood, deleteSleep } = await import('./client')
    await logActivity({ steps: 5000, activeMinutes: 30 })
    await logMood({ score: 4, label: 'Good' })
    await deleteSleep('s1')

    expect(fetchSpy).toHaveBeenNthCalledWith(
      1,
      '/api/diary/activity',
      expect.objectContaining({ method: 'POST' }),
    )
    expect(fetchSpy).toHaveBeenNthCalledWith(
      2,
      '/api/diary/mood',
      expect.objectContaining({ method: 'POST' }),
    )
    expect(fetchSpy).toHaveBeenNthCalledWith(
      3,
      '/api/diary/sleep/s1',
      expect.objectContaining({ method: 'DELETE' }),
    )
  })

  it('throws formatted error when wellness endpoint fails', async () => {
    const { saveTokens } = await import('../auth/tokenStorage')
    await saveTokens({
      accessToken: 'access',
      refreshToken: 'refresh',
      tokenType: 'Bearer',
      expiresIn: 900,
    })

    const fetchSpy = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ message: 'Bad date' }), { status: 400 }))
    vi.stubGlobal('fetch', fetchSpy)
    vi.stubEnv('VITE_API_BASE_URL', '')

    const { fetchActivity } = await import('./client')
    await expect(fetchActivity('invalid')).rejects.toThrow(/Bad date|400/)
  })
})
