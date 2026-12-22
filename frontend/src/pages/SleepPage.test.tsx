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

  it('renders sleep summary, stages bar, metrics, rolling debt, schedule score, 7-night trends, and log entries without recovery note', async () => {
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
          sleepDebtMin: 18,
          scheduleScore: 86,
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
          sleepDebtMin: 0,
          scheduleScore: null,
          activity: null,
          mood: null,
        }
      }
      return {
        date,
        targets: { steps: 10000, activeMinutes: 45, sleepMin: 480 },
        sleep: null,
        sleepDebtMin: null,
        scheduleScore: null,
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
    // Rolling 7-night sleep debt from wellness summary
    expect(screen.getByText('0h 18m')).toBeInTheDocument()
    expect(await screen.findByLabelText('7-night sleep quality trend')).toBeInTheDocument()
    expect(screen.getByLabelText('7-night sleep duration trend')).toBeInTheDocument()
    expect(screen.getByText('86 / 100')).toBeInTheDocument()
    expect(screen.getByText('Consistent')).toBeInTheDocument()
    expect(screen.queryByText('No schedule consistency score available yet.')).not.toBeInTheDocument()
    expect(screen.queryByText('Recovery note')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Sleep logs')).toBeInTheDocument()
    expect(screen.getAllByText('Health Connect')).toHaveLength(1)
  })

  it('shows sleep debt from the first night even before schedule consistency is available', async () => {
    const today = formatLocalDate()

    vi.spyOn(client, 'fetchWellnessSummary').mockImplementation(async (date) => ({
      date,
      targets: { steps: 10000, activeMinutes: 45, sleepMin: 480 },
      sleep:
        date === today
          ? {
              sleepId: 's1',
              durationMin: 450,
              qualityScore: 80,
              qualityLabel: 'Good',
              bedtime: '23:30',
              wakeTime: '07:00',
            }
          : null,
      sleepDebtMin: date === today ? 30 : null,
      scheduleScore: null,
      activity: null,
      mood: null,
    }))
    vi.spyOn(client, 'fetchDiarySleep').mockResolvedValue([])
    vi.spyOn(client, 'fetchSleep').mockResolvedValue([])

    renderPage()

    expect(await screen.findByText('0h 30m')).toBeInTheDocument()
    expect(screen.getByText('Log at least 2 nights of sleep to see your schedule consistency score.')).toBeInTheDocument()
    expect(screen.queryByText('Recovery note')).not.toBeInTheDocument()
  })

  it('shows honest empty states when no sleep, stages, or trends exist and QuickLogSheet omits sleep note input', async () => {
    vi.spyOn(client, 'fetchWellnessSummary').mockImplementation(async (date) => ({
      date,
      targets: { steps: 10000, activeMinutes: 45, sleepMin: 480 },
      sleep: null,
      sleepDebtMin: null,
      scheduleScore: null,
      activity: null,
      mood: null,
    }))
    vi.spyOn(client, 'fetchDiarySleep').mockResolvedValue([])
    vi.spyOn(client, 'fetchSleep').mockResolvedValue([])

    renderPage()

    expect(await screen.findByText("Log last night's sleep")).toBeInTheDocument()
    expect(await screen.findByText('No sleep stage data recorded for this night.')).toBeInTheDocument()
    expect(screen.getByText('Log at least 2 nights of sleep to see your schedule consistency score.')).toBeInTheDocument()
    expect(screen.getByText('No quality scores recorded in the last 7 nights.')).toBeInTheDocument()
    expect(screen.getByText('No sleep durations recorded in the last 7 nights.')).toBeInTheDocument()
    expect(screen.queryByText('Recovery note')).not.toBeInTheDocument()
    expect(screen.getByText(/No sleep logs recorded for this date yet/i)).toBeInTheDocument()

    fireEvent.click(screen.getAllByRole('button', { name: 'Log sleep' })[0])
    expect(screen.getByRole('dialog', { name: 'Log sleep' })).toBeInTheDocument()
    expect(screen.queryByLabelText(/Note/i)).not.toBeInTheDocument()
  })
})
