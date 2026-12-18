import { fireEvent, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import type { ReactElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import SleepDetailPage from './SleepDetailPage'
import VitalsDetailPage from './VitalsDetailPage'
import * as client from '../../api/client'
import * as hc from '../../platform/healthConnect'

vi.mock('../../platform/healthConnect', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../platform/healthConnect')>()
  return { ...actual, getStatus: vi.fn(), getPermissions: vi.fn() }
})
vi.mock('../../api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/client')>()
  return { ...actual, fetchSleep: vi.fn(), fetchLatestVitals: vi.fn() }
})

const granted = Object.fromEntries(hc.HC_TYPES.map((t) => [t, 'GRANTED'])) as unknown as hc.HcPermissions

function renderIn(ui: ReactElement) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.mocked(hc.getStatus).mockResolvedValue({ availability: 'available', backgroundReadSupported: false })
  vi.mocked(hc.getPermissions).mockResolvedValue(granted)
})

afterEach(() => {
  vi.clearAllMocks()
})

describe('sleep detail', () => {
  it('a failed fetch shows the error with retry, and no empty message', async () => {
    vi.mocked(client.fetchSleep).mockRejectedValueOnce(new Error('500')).mockResolvedValueOnce([])
    renderIn(<SleepDetailPage />)

    expect(await screen.findByText('Could not load this from the server. It is not an empty day.')).toBeInTheDocument()
    expect(screen.queryByText('No sleep recorded this week.')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('No sleep recorded this week.')).toBeInTheDocument()
  })
})

describe('vitals detail', () => {
  it('a failed fetch shows the error, never the empty dash on any card', async () => {
    vi.mocked(client.fetchLatestVitals).mockRejectedValue(new Error('500'))
    renderIn(<VitalsDetailPage />)

    expect((await screen.findAllByText('Could not load this from the server. It is not an empty day.'))).toHaveLength(5)
    expect(screen.queryByLabelText('No data')).not.toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Try again' })).toHaveLength(5)
  })

  it('while loading, the cards show loading, not the empty dash', () => {
    vi.mocked(client.fetchLatestVitals).mockReturnValue(new Promise(() => {}))
    renderIn(<VitalsDetailPage />)
    expect(screen.getAllByText('Loading…').length).toBeGreaterThan(0)
    expect(screen.queryByLabelText('No data')).not.toBeInTheDocument()
  })
})

describe('in a browser (not_native)', () => {
  beforeEach(() => {
    vi.mocked(hc.getStatus).mockResolvedValue({ availability: 'not_native', backgroundReadSupported: false })
    vi.mocked(hc.getPermissions).mockResolvedValue(Object.fromEntries(hc.HC_TYPES.map((t) => [t, 'DENIED'])) as hc.HcPermissions)
  })

  it('sleep detail lists the server-synced nights', async () => {
    vi.mocked(client.fetchSleep).mockResolvedValue([
      { id: 1, hcRecordId: 'x', startTime: '', endTime: '', localDate: '2026-12-18', durationMinutes: 430, dataOrigin: 'x', title: null, deepMinutes: null, remMinutes: null, lightMinutes: null, awakeMinutes: null },
    ])
    renderIn(<SleepDetailPage />)

    expect(await screen.findByText('430 min')).toBeInTheDocument()
    expect(screen.queryByText('Health data is available in the NutriTrack Android app.')).not.toBeInTheDocument()
  })

  it('vitals show the server-synced latest readings', async () => {
    vi.mocked(client.fetchLatestVitals).mockResolvedValue([
      { recordType: 'RESTING_HEART_RATE', time: '', value: 58, value2: null, subtype: null, location: null, dataOrigin: 'x' },
    ])
    renderIn(<VitalsDetailPage />)

    expect(await screen.findByText('58 bpm')).toBeInTheDocument()
    expect(screen.queryByText(/Not shared/)).not.toBeInTheDocument()
  })
})
