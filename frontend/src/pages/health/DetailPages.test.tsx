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
  return { ...actual, fetchSleep: vi.fn(), fetchLatestVitals: vi.fn(), fetchVitals: vi.fn() }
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
  vi.mocked(client.fetchVitals).mockResolvedValue([])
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

  it('renders a 14-day time-series chart with min/avg/max summary alongside the latest reading', async () => {
    const today = new Date()
    const pad = (n: number) => String(n).padStart(2, '0')
    const dayStr = (offsetDays: number) => {
      const d = new Date(today)
      d.setDate(d.getDate() - offsetDays)
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
    }

    vi.mocked(client.fetchLatestVitals).mockResolvedValue([
      {
        recordType: 'RESTING_HEART_RATE',
        time: today.toISOString(),
        value: 58,
        value2: null,
        subtype: null,
        location: null,
        dataOrigin: 'wearable',
      },
    ])
    vi.mocked(client.fetchVitals).mockImplementation(async ({ type }) => {
      if (type !== 'RESTING_HEART_RATE') return []
      return [
        {
          id: 1,
          hcRecordId: 'r1',
          recordType: 'RESTING_HEART_RATE',
          startTime: today.toISOString(),
          endTime: today.toISOString(),
          localDate: dayStr(4),
          value: 62,
          value2: null,
          subtype: null,
          location: null,
          dataOrigin: 'wearable',
        },
        {
          id: 2,
          hcRecordId: 'r2',
          recordType: 'RESTING_HEART_RATE',
          startTime: today.toISOString(),
          endTime: today.toISOString(),
          localDate: dayStr(2),
          value: 60,
          value2: null,
          subtype: null,
          location: null,
          dataOrigin: 'wearable',
        },
        {
          id: 3,
          hcRecordId: 'r3',
          recordType: 'RESTING_HEART_RATE',
          startTime: today.toISOString(),
          endTime: today.toISOString(),
          localDate: dayStr(0),
          value: 58,
          value2: null,
          subtype: null,
          location: null,
          dataOrigin: 'wearable',
        },
      ]
    })

    renderIn(<VitalsDetailPage />)

    expect(await screen.findByText('58 bpm')).toBeInTheDocument()
    expect(await screen.findByRole('img', { name: 'Resting heart rate, 14 days, 3 recorded' })).toBeInTheDocument()
    const summary = screen.getByLabelText('Resting heart rate summary')
    expect(summary).toHaveTextContent('Min')
    expect(summary).toHaveTextContent('58 bpm')
    expect(summary).toHaveTextContent('Avg')
    expect(summary).toHaveTextContent('60 bpm')
    expect(summary).toHaveTextContent('Max')
    expect(summary).toHaveTextContent('62 bpm')
    expect(client.fetchVitals).toHaveBeenCalledTimes(5)
  })

  it('shows empty message when latest reading exists but no readings fall in the 14-day window', async () => {
    vi.mocked(client.fetchLatestVitals).mockResolvedValue([
      {
        recordType: 'OXYGEN_SATURATION',
        time: '2025-01-01T00:00:00Z',
        value: 98,
        value2: null,
        subtype: null,
        location: null,
        dataOrigin: 'wearable',
      },
    ])
    vi.mocked(client.fetchVitals).mockResolvedValue([])

    renderIn(<VitalsDetailPage />)

    expect(await screen.findByText('98 %')).toBeInTheDocument()
    expect(await screen.findByText('No readings in the last 14 days.')).toBeInTheDocument()
  })

  it('shows chart retry state without hiding the latest reading when the series query fails', async () => {
    vi.mocked(client.fetchLatestVitals).mockResolvedValue([
      {
        recordType: 'BODY_TEMPERATURE',
        time: new Date().toISOString(),
        value: 36.7,
        value2: null,
        subtype: null,
        location: null,
        dataOrigin: 'wearable',
      },
    ])
    vi.mocked(client.fetchVitals).mockImplementation(async ({ type }) => {
      if (type === 'BODY_TEMPERATURE') throw new Error('503')
      return []
    })

    renderIn(<VitalsDetailPage />)

    expect(await screen.findByText('36.7 °C')).toBeInTheDocument()
    expect(await screen.findByText('Could not load the 14-day trend.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retry chart' })).toBeInTheDocument()
  })
})
