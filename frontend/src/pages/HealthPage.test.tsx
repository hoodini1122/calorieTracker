import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import HealthPage from './HealthPage'
import * as client from '../api/client'
import * as hc from '../platform/healthConnect'
import * as durable from '../platform/healthDurableLock'
import { HEALTH_CONNECT_PLAY_URL } from '../health/healthConfig'
import { ThemeProvider } from '../theme/theme'

vi.mock('../platform/healthConnect', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../platform/healthConnect')>()
  return { ...actual, getStatus: vi.fn(), getPermissions: vi.fn(), readChanges: vi.fn(), requestPermissions: vi.fn() }
})
vi.mock('../platform/healthDurableLock', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../platform/healthDurableLock')>()
  return { ...actual, durableLockSupported: vi.fn(() => true) }
})
vi.mock('../api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/client')>()
  return {
    ...actual,
    fetchHealthDaily: vi.fn(),
    fetchHealthSyncStatus: vi.fn(),
    fetchSleep: vi.fn(),
    fetchSleepNights: vi.fn(),
    fetchStress: vi.fn(),
    fetchVitalsOverview: vi.fn(),
    fetchLatestVitals: vi.fn(),
    fetchVitals: vi.fn(),
    fetchWellnessSummary: vi.fn(),
    fetchWater: vi.fn(),
    fetchMood: vi.fn(),
    fetchWeightHistory: vi.fn(),
    fetchMe: vi.fn(),
  }
})

const granted = {
  STEPS: 'GRANTED',
  SLEEP_SESSION: 'GRANTED',
  HEART_RATE: 'GRANTED',
  RESTING_HEART_RATE: 'GRANTED',
  HRV_RMSSD: 'GRANTED',
} as unknown as hc.HcPermissions
const allDenied = Object.fromEntries(hc.HC_TYPES.map((t) => [t, 'DENIED'])) as hc.HcPermissions

function mockSecondaryEmpty() {
  vi.mocked(client.fetchHealthSyncStatus).mockResolvedValue([])
  vi.mocked(client.fetchSleepNights).mockResolvedValue([])
  vi.mocked(client.fetchStress).mockResolvedValue({
    date: '2026-12-18',
    method: 'hrv-hr-v1',
    bands: { low: [0, 33], moderate: [34, 66], high: [67, 100] },
    awake: { status: 'NO_HRV', start: null, end: null, latest: null, average: null, lowest: null, highest: null, levelSec: null, unmeasuredSec: null, excludedSec: null, slots: [] },
    duringSleep: { status: 'NO_HRV', start: null, end: null, latest: null, average: null, lowest: null, highest: null, levelSec: null, unmeasuredSec: null, excludedSec: null, slots: [] },
  })
  vi.mocked(client.fetchVitalsOverview).mockResolvedValue({
    date: '2026-12-18',
    restingHeartRate: null,
    metrics: [],
  })
  vi.mocked(client.fetchVitals).mockResolvedValue([])
  vi.mocked(client.fetchWellnessSummary).mockResolvedValue({
    date: '2026-12-18',
    targets: { steps: 10000, activeMinutes: 45, sleepMin: 480 },
    sleep: null,
    activity: null,
    mood: null,
  })
  vi.mocked(client.fetchWater).mockResolvedValue([])
  vi.mocked(client.fetchMood).mockResolvedValue([])
  vi.mocked(client.fetchWeightHistory).mockResolvedValue([])
  vi.mocked(client.fetchMe).mockResolvedValue({
    id: 'u1',
    email: 'alex@example.com',
    displayName: 'Alex',
    avatarUrl: null,
    role: 'USER',
    sex: null,
    birthDate: null,
    heightCm: null,
    activityLevel: null,
    objective: 'MAINTAIN',
  })
}

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <MemoryRouter>
          <HealthPage />
        </MemoryRouter>
      </ThemeProvider>
    </QueryClientProvider>,
  )
}

function withData(steps: number | null, heart: number | null, sleepMinutes: number | null) {
  vi.mocked(client.fetchHealthDaily).mockResolvedValue({
    from: '2026-12-18',
    to: '2026-12-18',
    days: [{ date: '2026-12-18', metrics: { STEPS: steps === null ? null : { sum: steps, min: 0, max: 0, avg: 0, count: 1 } } }],
  })
  vi.mocked(client.fetchSleep).mockResolvedValue(
    sleepMinutes === null && sleepMinutes !== 0
      ? []
      : [
          {
            id: 1,
            hcRecordId: 'x',
            startTime: '2026-12-17T23:00:00Z',
            endTime: '2026-12-18T07:00:00Z',
            localDate: '2026-12-18',
            durationMinutes: sleepMinutes,
            dataOrigin: 'com.example',
            title: null,
            deepMinutes: null,
            remMinutes: null,
            lightMinutes: null,
            awakeMinutes: null,
          },
        ],
  )
  vi.mocked(client.fetchLatestVitals).mockResolvedValue(
    heart === null ? [] : [{ recordType: 'HEART_RATE', time: '2026-12-18T07:00:00Z', value: heart, value2: null, subtype: null, location: null, dataOrigin: 'com.example' }],
  )
}

beforeEach(() => {
  mockSecondaryEmpty()
})

afterEach(() => {
  vi.clearAllMocks()
  vi.mocked(durable.durableLockSupported).mockReturnValue(true)
})

describe('HealthPage degradation and empty-versus-zero', () => {
  it.each([
    ['unsupported', 'Health Connect is not available on this phone.'],
    ['install_required', 'Health Connect is not installed on this phone.'],
    ['update_required', 'Health Connect needs an update before NutriTrack can read it.'],
  ] as const)('%s renders its own state and no data cards', async (availability, copy) => {
    vi.mocked(hc.getStatus).mockResolvedValue({ availability, backgroundReadSupported: false })
    vi.mocked(hc.getPermissions).mockResolvedValue(granted)
    renderPage()

    expect(await screen.findAllByText(copy)).not.toHaveLength(0)
    expect(client.fetchHealthDaily).not.toHaveBeenCalled()
    expect(client.fetchSleep).not.toHaveBeenCalled()
    expect(client.fetchLatestVitals).not.toHaveBeenCalled()
  })

  it('update_required shows the call to action to the Play listing', async () => {
    vi.mocked(hc.getStatus).mockResolvedValue({ availability: 'update_required', backgroundReadSupported: false })
    vi.mocked(hc.getPermissions).mockResolvedValue(granted)
    renderPage()

    const links = await screen.findAllByRole('link', { name: 'Update Health Connect' })
    expect(links.length).toBeGreaterThan(0)
    for (const link of links) expect(link).toHaveAttribute('href', HEALTH_CONNECT_PLAY_URL)
  })

  it('runtime_unsupported shows the unavailable state and attempts no sync or read', async () => {
    vi.mocked(durable.durableLockSupported).mockReturnValue(false)
    renderPage()

    expect((await screen.findAllByText(/Health sync is unavailable on this device/)).length).toBeGreaterThan(0)
    expect(hc.getStatus).not.toHaveBeenCalled()
    expect(hc.getPermissions).not.toHaveBeenCalled()
    expect(hc.readChanges).not.toHaveBeenCalled()
  })

  it('a denied type degrades its own card and never shows zero', async () => {
    vi.mocked(hc.getStatus).mockResolvedValue({ availability: 'available', backgroundReadSupported: false })
    vi.mocked(hc.getPermissions).mockResolvedValue(allDenied)
    renderPage()

    await waitFor(() => expect(screen.getAllByText(/Not shared/).length).toBeGreaterThan(0))
    expect(screen.queryByText('0')).not.toBeInTheDocument()
  })

  it('null renders empty, zero renders zero, and a number renders the number', async () => {
    vi.mocked(hc.getStatus).mockResolvedValue({ availability: 'available', backgroundReadSupported: false })
    vi.mocked(hc.getPermissions).mockResolvedValue(granted)

    withData(null, null, null)
    const first = renderPage()
    expect(await screen.findByText('No steps recorded today.')).toBeInTheDocument()
    expect(screen.getByText('No sleep recorded for last night.')).toBeInTheDocument()
    first.unmount()

    withData(0, 0, 0)
    const second = renderPage()
    await waitFor(() => expect(screen.getAllByText('0').length).toBeGreaterThanOrEqual(2))
    second.unmount()

    withData(8000, 72, 412)
    renderPage()
    expect((await screen.findAllByText('8,000')).length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText('72 bpm')).toBeInTheDocument()
    expect(screen.getByText('412 min')).toBeInTheDocument()
  })

  it('no health value appears in any console call on these paths', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}))
    vi.mocked(hc.getStatus).mockResolvedValue({ availability: 'available', backgroundReadSupported: false })
    vi.mocked(hc.getPermissions).mockResolvedValue(granted)
    withData(8123, 72, 412)
    renderPage()
    await screen.findAllByText('8,123')

    const logged = spies.flatMap((spy) => spy.mock.calls.map((args) => args.map(String).join(' ')))
    for (const text of logged) {
      expect(text).not.toContain('8123')
      expect(text).not.toContain('72')
    }
    spies.forEach((spy) => spy.mockRestore())
  })
})

describe('web (not_native): read-only server data', () => {
  it('reads the synced data and makes no Health Connect call', async () => {
    vi.mocked(hc.getStatus).mockResolvedValue({ availability: 'not_native', backgroundReadSupported: false })
    vi.mocked(hc.getPermissions).mockResolvedValue(allDenied)
    withData(4321, 72, 412)
    renderPage()

    expect((await screen.findAllByText('4,321')).length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText('412 min')).toBeInTheDocument()
    expect(screen.getByText('72 bpm')).toBeInTheDocument()
    expect(client.fetchHealthDaily).toHaveBeenCalled()
    expect(hc.readChanges).not.toHaveBeenCalled()
    expect(hc.requestPermissions).not.toHaveBeenCalled()
  })

  it('empty stays empty: a day with nothing synced shows the dash, not zero', async () => {
    vi.mocked(hc.getStatus).mockResolvedValue({ availability: 'not_native', backgroundReadSupported: false })
    vi.mocked(hc.getPermissions).mockResolvedValue(allDenied)
    withData(null, null, null)
    renderPage()

    expect(await screen.findByText('No steps recorded today.')).toBeInTheDocument()
    expect(screen.getAllByLabelText('No data').length).toBeGreaterThan(0)
    expect(screen.queryByText('0')).not.toBeInTheDocument()
  })

  it('a failed read is the error state, not the empty dash', async () => {
    vi.mocked(hc.getStatus).mockResolvedValue({ availability: 'not_native', backgroundReadSupported: false })
    vi.mocked(hc.getPermissions).mockResolvedValue(allDenied)
    withData(null, null, null)
    vi.mocked(client.fetchHealthDaily).mockRejectedValueOnce(new Error('network'))
    renderPage()

    expect(await screen.findByText('Could not load this from the server. It is not an empty day.')).toBeInTheDocument()
    expect(screen.queryByText('No steps recorded today.')).not.toBeInTheDocument()
  })

  it('a type the phone never shared is hidden, not shown as denied or zero', async () => {
    vi.mocked(hc.getStatus).mockResolvedValue({ availability: 'not_native', backgroundReadSupported: false })
    vi.mocked(hc.getPermissions).mockResolvedValue(allDenied)
    withData(null, null, null)
    renderPage()

    await screen.findByText('No steps recorded today.')
    expect(screen.queryByText(/Not shared/)).not.toBeInTheDocument()
    expect(screen.queryByText('0')).not.toBeInTheDocument()
  })

  it('the page says the data comes from the Android app and updates only when it syncs', async () => {
    vi.mocked(hc.getStatus).mockResolvedValue({ availability: 'not_native', backgroundReadSupported: false })
    vi.mocked(hc.getPermissions).mockResolvedValue(allDenied)
    withData(null, null, null)
    renderPage()

    expect(
      await screen.findByText(
        'Read-only here. The data comes from the NutriTrack Android app on your phone and updates only when that app syncs.',
      ),
    ).toBeInTheDocument()
  })

  it('the old "available in the Android app" copy is gone', async () => {
    vi.mocked(hc.getStatus).mockResolvedValue({ availability: 'not_native', backgroundReadSupported: false })
    vi.mocked(hc.getPermissions).mockResolvedValue(allDenied)
    withData(4321, 72, 412)
    renderPage()

    await screen.findAllByText('4,321')
    expect(screen.queryByText(/available in the NutriTrack Android app/)).not.toBeInTheDocument()
  })
})

describe('a failed fetch is not an empty day', () => {
  it('a rejected query shows the error with retry, not the empty dash, and retry recovers', async () => {
    vi.mocked(hc.getStatus).mockResolvedValue({ availability: 'available', backgroundReadSupported: false })
    vi.mocked(hc.getPermissions).mockResolvedValue(granted)
    withData(8000, 72, 412)
    vi.mocked(client.fetchHealthDaily).mockRejectedValueOnce(new Error('network'))
    renderPage()

    expect(await screen.findByText('Could not load this from the server. It is not an empty day.')).toBeInTheDocument()
    expect(screen.queryByText('No steps recorded today.')).not.toBeInTheDocument()
    expect(screen.getByText('412 min')).toBeInTheDocument()
    expect(screen.getByText('72 bpm')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect((await screen.findAllByText('8,000')).length).toBeGreaterThanOrEqual(1)
    expect(screen.queryByText(/Could not load/)).not.toBeInTheDocument()
  })

  it('a resolved empty query still renders the empty dash, not the error', async () => {
    vi.mocked(hc.getStatus).mockResolvedValue({ availability: 'available', backgroundReadSupported: false })
    vi.mocked(hc.getPermissions).mockResolvedValue(granted)
    withData(null, null, null)
    renderPage()

    expect(await screen.findByText('No steps recorded today.')).toBeInTheDocument()
    expect(screen.getAllByLabelText('No data').length).toBeGreaterThan(0)
    expect(screen.queryByText(/Could not load/)).not.toBeInTheDocument()
  })
})

describe('preview-parity redesign sections', () => {
  it('renders steps hero ring/band, metric grid with BMI, 30d weight chart, biometrics, and 7-day sparklines without preview banners', async () => {
    const nowIso = new Date().toISOString()
    const today = nowIso.slice(0, 10)
    vi.mocked(hc.getStatus).mockResolvedValue({ availability: 'not_native', backgroundReadSupported: false })
    vi.mocked(hc.getPermissions).mockResolvedValue(allDenied)
    vi.mocked(client.fetchHealthDaily).mockResolvedValue({
      from: today,
      to: today,
      days: [{ date: today, metrics: { STEPS: { sum: 9420, min: 0, max: 0, avg: 0, count: 1 } } }],
    })
    vi.mocked(client.fetchSleep).mockResolvedValue([
      {
        id: 1,
        hcRecordId: 's1',
        startTime: nowIso,
        endTime: nowIso,
        localDate: today,
        durationMinutes: 462,
        dataOrigin: 'com.example',
        title: null,
        deepMinutes: 90,
        remMinutes: 100,
        lightMinutes: 250,
        awakeMinutes: 22,
      },
    ])
    vi.mocked(client.fetchLatestVitals).mockResolvedValue([
      { recordType: 'HEART_RATE', time: nowIso, value: 68, value2: null, subtype: null, location: null, dataOrigin: 'com.example' },
      { recordType: 'RESTING_HEART_RATE', time: nowIso, value: 58, value2: null, subtype: null, location: null, dataOrigin: 'com.example' },
      { recordType: 'HRV_RMSSD', time: nowIso, value: 62, value2: null, subtype: null, location: null, dataOrigin: 'com.example' },
    ])
    vi.mocked(client.fetchVitals).mockResolvedValue([
      { id: 1, hcRecordId: 'r1', recordType: 'RESTING_HEART_RATE', startTime: nowIso, endTime: nowIso, localDate: today, value: 58, value2: null, subtype: null, location: null, dataOrigin: 'com.example' },
    ])
    vi.mocked(client.fetchWellnessSummary).mockResolvedValue({
      date: today,
      targets: { steps: 10000, activeMinutes: 45, sleepMin: 480 },
      sleep: null,
      activity: { activityId: 'a1', steps: 9420, activeMinutes: 48 },
      mood: { moodId: 'm1', score: 4, label: 'Good' },
    })
    vi.mocked(client.fetchWater).mockResolvedValue([
      { id: 'w1', amountMl: 1850, loggedAt: nowIso },
    ])
    vi.mocked(client.fetchMood).mockResolvedValue([
      { id: 'm1', score: 4, label: 'Good', date: today, loggedAt: nowIso, createdAt: nowIso },
    ])
    vi.mocked(client.fetchWeightHistory).mockResolvedValue([
      { id: 'wt1', weightKg: 74.0, measuredAt: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString() },
      { id: 'wt2', weightKg: 72.6, measuredAt: nowIso },
    ])
    vi.mocked(client.fetchMe).mockResolvedValue({
      id: 'u1',
      email: 'alex@example.com',
      displayName: 'Alex',
      avatarUrl: null,
      role: 'USER',
      sex: null,
      birthDate: null,
      heightCm: 180,
      activityLevel: null,
      objective: 'MAINTAIN',
    })

    renderPage()

    expect((await screen.findAllByText('9,420')).length).toBeGreaterThanOrEqual(1)
    expect(screen.getByLabelText(/Daily movement/i)).toBeInTheDocument()
    expect(screen.getByLabelText(/Steps goal/i)).toBeInTheDocument()
    expect(screen.getByText('48 min')).toBeInTheDocument()
    expect(screen.getByText('1,850 ml')).toBeInTheDocument()
    expect(screen.getAllByText('72.6 kg').length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText('22.4')).toBeInTheDocument()
    expect(screen.getByLabelText('Weight trend')).toBeInTheDocument()
    expect(screen.getByText('58 bpm')).toBeInTheDocument()
    expect(screen.getByText('62 ms')).toBeInTheDocument()
    expect(screen.getByText('4 / 5')).toBeInTheDocument()
    expect(await screen.findByLabelText('7-day steps trend')).toBeInTheDocument()
    expect(await screen.findByLabelText('7-day resting heart rate trend')).toBeInTheDocument()
    expect(screen.getByLabelText('Last night sleep stages breakdown')).toBeInTheDocument()

    // Read-only production links present; no preview banner or badges.
    expect(screen.getAllByRole('link', { name: 'Sleep detail' }).length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByRole('link', { name: 'Vitals' }).length).toBeGreaterThanOrEqual(1)
    expect(screen.getByRole('link', { name: 'Trends' })).toHaveAttribute('href', '/health/trends')
    expect(screen.getByRole('link', { name: 'Health Connect and sync settings' })).toHaveAttribute(
      'href',
      '/settings/health',
    )
    expect(screen.queryByText(/Preview data/i)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Log /i })).not.toBeInTheDocument()
  })
})
