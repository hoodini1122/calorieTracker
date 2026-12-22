import { fireEvent, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import SleepPage from './SleepPage'
import * as client from '../api/client'
import { formatLocalDate, shiftLocalDate } from '../diary/formatDay'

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

  it('renders sleep summary, stages bar, metrics, 7-night trends, recovery note, and log entries', async () => {
    const today = formatLocalDate()
    const yesterday = shiftLocalDate(today, -1)

    vi.spyOn(client, 'fetchWellnessSummary').mockImplementation(async (date) => {
      if (date === today) {
        return {
          date,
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
        }
      }
      if (date === yesterday) {
        return {
          date,
          targets: { steps: 10000, activeMinutes: 45, sleepMin: 480 },
          sleep: {
            sleepId: 's0',
            durationMin: 498,
            qualityScore: 90,
            qualityLabel: 'Good',
            bedtime: '22:45',
            wakeTime: '07:03',
          },
          activity: null,
          mood: null,
        }
      }
      return {
        date,
        targets: { steps: 10000, activeMinutes: 45, sleepMin: 480 },
        sleep: null,
        activity: null,
        mood: null,
      }
    })
    vi.spyOn(client, 'fetchDiarySleep').mockResolvedValue([
      {
        id: 's1',
        startedAt: `${yesterday}T23:18:00Z`,
        endedAt: `${today}T07:00:00Z`,
        durationMin: 462,
        qualityScore: 84,
        note: 'Rested',
        source: 'HEALTH_CONNECT',
        sourceId: 'hc-1',
        date: today,
        createdAt: `${today}T07:05:00Z`,
      },
      {
        id: 's2',
        startedAt: `${today}T14:00:00Z`,
        endedAt: `${today}T14:30:00Z`,
        durationMin: 30,
        qualityScore: null,
        note: 'Nap',
        date: today,
        createdAt: `${today}T14:35:00Z`,
      },
    ])
    vi.spyOn(client, 'fetchSleep').mockResolvedValue([
      {
        id: 1,
        hcRecordId: 'hc-1',
        startTime: `${yesterday}T23:18:00Z`,
        endTime: `${today}T07:00:00Z`,
        localDate: today,
        durationMinutes: 462,
        dataOrigin: 'com.example',
        title: null,
        deepMinutes: 90,
        remMinutes: 105,
        lightMinutes: 245,
        awakeMinutes: 22,
      },
    ])

    renderPage()

    expect((await screen.findAllByText('7h 42m')).length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText('Bedtime 23:18')).toBeInTheDocument()
    expect(screen.getByText('Wake 07:00')).toBeInTheDocument()
    expect(await screen.findByLabelText('Sleep stages breakdown')).toBeInTheDocument()
    // Time in bed = 462 + 22 awake = 484 min = 8h 04m
    expect(screen.getByText('8h 04m')).toBeInTheDocument()
    // 7-night avg of (462, 498) = 480 min = 8h 00m
    expect(screen.getByText('8h 00m')).toBeInTheDocument()
    expect(await screen.findByLabelText('7-night sleep quality trend')).toBeInTheDocument()
    expect(screen.getByLabelText('7-night sleep duration trend')).toBeInTheDocument()
    expect(screen.getByText('No schedule consistency score available yet.')).toBeInTheDocument()
    expect(screen.getByText('Rested')).toBeInTheDocument()
    expect(screen.getByLabelText('Sleep logs')).toBeInTheDocument()
    expect(screen.getAllByText('Health Connect')).toHaveLength(1)
  })

  it('shows honest empty states when no sleep, stages, trends, or recovery note exist and opens QuickLogSheet', async () => {
    vi.spyOn(client, 'fetchWellnessSummary').mockImplementation(async (date) => ({
      date,
      targets: { steps: 10000, activeMinutes: 45, sleepMin: 480 },
      sleep: null,
      activity: null,
      mood: null,
    }))
    vi.spyOn(client, 'fetchDiarySleep').mockResolvedValue([])
    vi.spyOn(client, 'fetchSleep').mockResolvedValue([])

    renderPage()

    expect(await screen.findByText("Log last night's sleep")).toBeInTheDocument()
    expect(await screen.findByText('No sleep stage data recorded for this night.')).toBeInTheDocument()
    expect(screen.getByText('No schedule consistency score available yet.')).toBeInTheDocument()
    expect(screen.getByText('No quality scores recorded in the last 7 nights.')).toBeInTheDocument()
    expect(screen.getByText('No sleep durations recorded in the last 7 nights.')).toBeInTheDocument()
    expect(screen.getByText('No recovery note recorded for this night.')).toBeInTheDocument()
    expect(screen.getByText(/No sleep logs recorded for this date yet/i)).toBeInTheDocument()

    fireEvent.click(screen.getAllByRole('button', { name: 'Log sleep' })[0])
    expect(screen.getByRole('dialog', { name: 'Log sleep' })).toBeInTheDocument()
  })
})
