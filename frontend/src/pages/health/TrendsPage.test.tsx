import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import TrendsPage from './TrendsPage'
import * as client from '../../api/client'
import * as hc from '../../platform/healthConnect'
import * as durable from '../../platform/healthDurableLock'
import { inclusiveDays } from '../../health/trends'

vi.mock('../../platform/healthConnect', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../platform/healthConnect')>()
  return { ...actual, getStatus: vi.fn(), getPermissions: vi.fn() }
})
vi.mock('../../platform/healthDurableLock', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../platform/healthDurableLock')>()
  return { ...actual, durableLockSupported: vi.fn(() => true) }
})
vi.mock('../../api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/client')>()
  return { ...actual, fetchHealthDaily: vi.fn(), fetchVitals: vi.fn() }
})

const allGranted = Object.fromEntries(hc.HC_TYPES.map((t) => [t, 'GRANTED'])) as unknown as hc.HcPermissions

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <TrendsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.mocked(hc.getStatus).mockResolvedValue({ availability: 'available', backgroundReadSupported: false })
  vi.mocked(hc.getPermissions).mockResolvedValue(allGranted)
  vi.mocked(client.fetchHealthDaily).mockResolvedValue({ from: '', to: '', days: [] })
  vi.mocked(client.fetchVitals).mockResolvedValue([])
})

afterEach(() => {
  vi.clearAllMocks()
  vi.mocked(durable.durableLockSupported).mockReturnValue(true)
})

describe('Trends', () => {
  it('a denied type shows no chart and never runs its query', async () => {
    vi.mocked(hc.getPermissions).mockResolvedValue({ ...allGranted, STEPS: 'DENIED' } as hc.HcPermissions)
    renderPage()

    expect(await screen.findByText(/Not shared/)).toBeInTheDocument()
    expect(screen.queryByRole('img', { name: /^Steps,/ })).not.toBeInTheDocument()
    const metrics = vi.mocked(client.fetchHealthDaily).mock.calls.flatMap(([input]) => input.metrics)
    expect(metrics).not.toContain('STEPS')
  })

  it('in a browser (not_native) every trend reads the server-synced data and charts it', async () => {
    vi.mocked(hc.getStatus).mockResolvedValue({ availability: 'not_native', backgroundReadSupported: false })
    vi.mocked(hc.getPermissions).mockResolvedValue(Object.fromEntries(hc.HC_TYPES.map((t) => [t, 'DENIED'])) as hc.HcPermissions)
    const today = new Date().toLocaleDateString('en-CA')
    vi.mocked(client.fetchHealthDaily).mockImplementation(async ({ metrics }) => ({
      from: today,
      to: today,
      days: [{ date: today, metrics: { [metrics[0]]: { sum: 5000, min: 0, max: 0, avg: 0, count: 1 } } }],
    }))
    vi.mocked(client.fetchVitals).mockResolvedValue([{ localDate: today, startTime: new Date().toISOString(), endTime: new Date().toISOString(), value: 58, value2: null, subtype: null, location: null, dataOrigin: 'x' }] as never)
    renderPage()

    expect(await screen.findByRole('img', { name: /^Steps,/ })).toBeInTheDocument()
    expect(await screen.findByRole('img', { name: /^Sleep,/ })).toBeInTheDocument()
    expect(await screen.findByRole('img', { name: /^Resting heart rate,/ })).toBeInTheDocument()
    expect(screen.queryByText('Health data is available in the NutriTrack Android app.')).not.toBeInTheDocument()
    expect(screen.queryByText(/Not shared/)).not.toBeInTheDocument()
    const metrics = vi.mocked(client.fetchHealthDaily).mock.calls.flatMap(([input]) => input.metrics)
    expect(metrics).toEqual(expect.arrayContaining(['STEPS', 'SLEEP_MIN']))
  })

  it('on a phone without Health Connect the degraded copy stays and nothing is fetched', async () => {
    vi.mocked(hc.getStatus).mockResolvedValue({ availability: 'unsupported', backgroundReadSupported: false })
    renderPage()

    expect(await screen.findAllByText('Health Connect is not available on this phone.')).toHaveLength(3)
    expect(client.fetchHealthDaily).not.toHaveBeenCalled()
    expect(client.fetchVitals).not.toHaveBeenCalled()
  })

  it('no data in a window renders the empty dash, never a zero', async () => {
    renderPage()
    expect(await screen.findAllByText('No data for this period.')).not.toHaveLength(0)
    expect(screen.queryByText('0')).not.toBeInTheDocument()
  })

  it('a failed trend shows its own error with retry, and the other trends still render', async () => {
    vi.mocked(client.fetchHealthDaily).mockImplementation(async ({ metrics }) => {
      if (metrics.includes('STEPS')) throw new Error('500')
      return { from: '', to: '', days: [] }
    })
    vi.mocked(client.fetchVitals).mockResolvedValue([{ localDate: new Date().toLocaleDateString('en-CA'), startTime: new Date().toISOString(), endTime: new Date().toISOString(), value: 58, value2: null, subtype: null, location: null, dataOrigin: 'x' }] as never)
    renderPage()

    expect(await screen.findByText('Could not load this from the server. It is not an empty day.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
    expect(await screen.findByRole('img', { name: /^Resting heart rate,/ })).toBeInTheDocument()
  })

  it('every request stays inside the server limits, for both buckets', async () => {
    renderPage()
    await waitFor(() => expect(client.fetchVitals).toHaveBeenCalled())
    fireEvent.click(screen.getByRole('button', { name: 'Monthly' }))
    await waitFor(() => expect(vi.mocked(client.fetchVitals).mock.calls.length).toBeGreaterThan(1))

    for (const [input] of vi.mocked(client.fetchHealthDaily).mock.calls) {
      expect(inclusiveDays(input.from, input.to)).toBeLessThanOrEqual(366)
    }
    for (const [input] of vi.mocked(client.fetchVitals).mock.calls) {
      expect(inclusiveDays(input.from, input.to)).toBeLessThanOrEqual(92)
    }
  })
})
