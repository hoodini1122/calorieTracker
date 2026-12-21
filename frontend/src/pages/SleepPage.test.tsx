import { fireEvent, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import SleepPage from './SleepPage'
import * as client from '../api/client'

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <MemoryRouter>
      <QueryClientProvider client={qc}>
        <SleepPage />
      </QueryClientProvider>
    </MemoryRouter>,
  )
}

describe('SleepPage', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('renders sleep summary, goal progress, and log entries', async () => {
    vi.spyOn(client, 'fetchWellnessSummary').mockResolvedValue({
      date: '2026-07-22',
      targets: { steps: 10000, activeMinutes: 45, sleepMin: 480 },
      sleep: {
        sleepId: 's1',
        durationMin: 462,
        qualityScore: 84,
        qualityLabel: 'Good',
        bedtime: '23:18',
        wakeTime: '07:00',
      },
      activity: null,
      mood: null,
    })
    vi.spyOn(client, 'fetchDiarySleep').mockResolvedValue([
      {
        id: 's1',
        startedAt: '2026-07-21T23:18:00Z',
        endedAt: '2026-07-22T07:00:00Z',
        durationMin: 462,
        qualityScore: 84,
        note: 'Rested',
        source: 'HEALTH_CONNECT',
        sourceId: 'hc-1',
        date: '2026-07-22',
        createdAt: '2026-07-22T07:05:00Z',
      },
      {
        id: 's2',
        startedAt: '2026-07-22T14:00:00Z',
        endedAt: '2026-07-22T14:30:00Z',
        durationMin: 30,
        qualityScore: null,
        note: 'Nap',
        date: '2026-07-22',
        createdAt: '2026-07-22T14:35:00Z',
      },
    ])

    renderPage()

    expect((await screen.findAllByText('7h 42m')).length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText('Bedtime 23:18')).toBeInTheDocument()
    expect(screen.getByText('Wake 07:00')).toBeInTheDocument()
    expect(screen.getByLabelText('Sleep logs')).toBeInTheDocument()
    expect(screen.getAllByText('Health Connect')).toHaveLength(1)
  })

  it('shows honest empty state and opens sleep QuickLogSheet', async () => {
    vi.spyOn(client, 'fetchWellnessSummary').mockResolvedValue({
      date: '2026-07-22',
      targets: { steps: 10000, activeMinutes: 45, sleepMin: 480 },
      sleep: null,
      activity: null,
      mood: null,
    })
    vi.spyOn(client, 'fetchDiarySleep').mockResolvedValue([])

    renderPage()

    expect(await screen.findByText("Log last night's sleep")).toBeInTheDocument()
    expect(screen.getByText(/No sleep logs recorded for this date yet/i)).toBeInTheDocument()

    fireEvent.click(screen.getAllByRole('button', { name: 'Log sleep' })[0])
    expect(screen.getByRole('dialog', { name: 'Log sleep' })).toBeInTheDocument()
  })
})
