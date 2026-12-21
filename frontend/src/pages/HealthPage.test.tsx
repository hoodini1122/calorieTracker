import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import HealthPage from './HealthPage'
import * as client from '../api/client'
import * as hc from '../platform/healthConnect'
import * as durable from '../platform/healthDurableLock'
import { HEALTH_CONNECT_PLAY_URL } from '../health/healthConfig'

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
    fetchSleep: vi.fn(),
    fetchLatestVitals: vi.fn(),
  }
})

const granted = { STEPS: 'GRANTED', SLEEP_SESSION: 'GRANTED', HEART_RATE: 'GRANTED' } as unknown as hc.HcPermissions
const allDenied = Object.fromEntries(hc.HC_TYPES.map((t) => [t, 'DENIED'])) as hc.HcPermissions

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <HealthPage />
      </MemoryRouter>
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
    expect(await screen.findByText('8,000')).toBeInTheDocument()
    expect(screen.getByText('72 bpm')).toBeInTheDocument()
    expect(screen.getByText('412 min')).toBeInTheDocument()
  })

  it('no health value appears in any console call on these paths', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}))
    vi.mocked(hc.getStatus).mockResolvedValue({ availability: 'available', backgroundReadSupported: false })
    vi.mocked(hc.getPermissions).mockResolvedValue(granted)
    withData(8123, 72, 412)
    renderPage()
    await screen.findByText('8,123')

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

    expect(await screen.findByText('4,321')).toBeInTheDocument()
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

    await screen.findByText('4,321')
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
    expect(await screen.findByText('8,000')).toBeInTheDocument()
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
