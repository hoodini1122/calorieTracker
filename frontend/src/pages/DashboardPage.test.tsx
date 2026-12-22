import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import DashboardPage from './DashboardPage'
import * as client from '../api/client'
import { formatLocalDate } from '../diary/formatDay'

const mockMe: client.UserProfile = {
  id: 'u1',
  email: 'alex@example.com',
  displayName: 'Alex',
  avatarUrl: null,
  role: 'USER',
  sex: null,
  birthDate: null,
  heightCm: 176,
  activityLevel: null,
  objective: 'MAINTAIN',
}

describe('DashboardPage', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    vi.setSystemTime(new Date(2026, 6, 28, 12, 0, 0))
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('renders the 4-section summary with Nutrition, Health, Sleep, and At a glance data', async () => {
    const today = formatLocalDate()
    vi.spyOn(client, 'fetchMe').mockResolvedValue(mockMe)
    vi.spyOn(client, 'fetchDiarySummary').mockImplementation(async (date) => ({
      date,
      totals: [
        { code: 'energy_kcal', amount: 1450, unit: 'kcal', target: 2100 },
        { code: 'protein', amount: 82, unit: 'g', target: 100 },
        { code: 'carbohydrates', amount: 180, unit: 'g', target: 250 },
        { code: 'fat', amount: 48, unit: 'g', target: 70 },
        { code: 'vitamin_d', amount: 6, unit: 'ug', target: 15 },
        { code: 'vitamin_c', amount: 90, unit: 'mg', target: 80 },
        { code: 'calcium', amount: 700, unit: 'mg', target: 1000 },
      ],
      water: { amountMl: 1200, targetMl: 2500 },
    }))
    vi.spyOn(client, 'fetchWeightHistory').mockResolvedValue([
      { id: 'w1', weightKg: 72.4, measuredAt: '2026-07-20T08:00:00Z' },
      { id: 'w2', weightKg: 72.1, measuredAt: '2026-07-22T08:00:00Z' },
    ])
    vi.spyOn(client, 'fetchGoals').mockResolvedValue([])
    vi.spyOn(client, 'fetchWellnessSummary').mockImplementation(async (date) => ({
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
      activity: { activityId: 'a1', steps: 8420, activeMinutes: 42 },
      mood: { moodId: 'm1', score: 4, label: 'Good' },
    }))
    vi.spyOn(client, 'fetchHealthDaily').mockResolvedValue({
      from: '2026-07-22',
      to: today,
      days: [
        { date: '2026-07-25', metrics: { STEPS: { sum: 7100, min: 0, max: 0, avg: 0, count: 1 } } },
        { date: '2026-07-26', metrics: { STEPS: { sum: 9200, min: 0, max: 0, avg: 0, count: 1 } } },
        { date: today, metrics: { STEPS: { sum: 8420, min: 0, max: 0, avg: 0, count: 1 } } },
      ],
    })
    vi.spyOn(client, 'fetchLatestVitals').mockResolvedValue([
      {
        recordType: 'RESTING_HEART_RATE',
        time: `${today}T07:00:00Z`,
        value: 58,
        value2: null,
        subtype: null,
        location: null,
        dataOrigin: 'com.example',
      },
      {
        recordType: 'HRV_RMSSD',
        time: `${today}T07:00:00Z`,
        value: 62,
        value2: null,
        subtype: null,
        location: null,
        dataOrigin: 'com.example',
      },
    ])
    vi.spyOn(client, 'fetchSleep').mockResolvedValue([
      {
        id: 1,
        hcRecordId: 'hc-sleep-1',
        startTime: '2026-07-27T23:18:00Z',
        endTime: '2026-07-28T07:00:00Z',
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

    renderWithClient(<DashboardPage />)

    expect(await screen.findByRole('heading', { name: 'Nutrition' })).toBeInTheDocument()
    expect(screen.getByLabelText(/Calories left/i)).toBeInTheDocument()
    expect(screen.getByText('650')).toBeInTheDocument()
    expect(screen.getByLabelText('Macros left')).toBeInTheDocument()
    expect(screen.getByText('18g left')).toBeInTheDocument()
    expect(screen.getByText('70g left')).toBeInTheDocument()
    expect(screen.getByText('22g left')).toBeInTheDocument()
    expect(screen.getByLabelText('This week')).toBeInTheDocument()

    expect(screen.getByRole('heading', { name: 'Health' })).toBeInTheDocument()
    expect(await screen.findByText('8,420')).toBeInTheDocument()
    expect(await screen.findByLabelText('7-day steps trend')).toBeInTheDocument()
    expect(screen.getByText('42 min')).toBeInTheDocument()
    expect(screen.getByText('1,200 ml')).toBeInTheDocument()
    expect(await screen.findByText('58 bpm')).toBeInTheDocument()
    expect(screen.getByText('HRV 62 ms')).toBeInTheDocument()

    expect(screen.getByRole('heading', { name: 'Sleep' })).toBeInTheDocument()
    expect(screen.getByText('7h 42m')).toBeInTheDocument()
    expect(screen.getByText('Bed 23:18')).toBeInTheDocument()
    expect(await screen.findByLabelText('Last night sleep stages breakdown')).toBeInTheDocument()

    expect(screen.getByRole('heading', { name: 'At a glance' })).toBeInTheDocument()
    expect(screen.getByLabelText('30-day weight sparkline')).toBeInTheDocument()
    expect(screen.getByLabelText('Micronutrient highlights')).toBeInTheDocument()

    expect(client.fetchDiarySummary).toHaveBeenCalledWith(today)
    expect(client.fetchWellnessSummary).toHaveBeenCalledWith(today)
    expect(client.fetchHealthDaily).toHaveBeenCalled()
    expect(client.fetchLatestVitals).toHaveBeenCalled()
    expect(client.fetchSleep).toHaveBeenCalled()
  })

  it('shows honest empty states when wellness data has not been logged', async () => {
    vi.spyOn(client, 'fetchMe').mockResolvedValue(mockMe)
    vi.spyOn(client, 'fetchDiarySummary').mockImplementation(async (date) => ({
      date,
      totals: [
        { code: 'energy_kcal', amount: 0, unit: 'kcal', target: 2100 },
        { code: 'protein', amount: 0, unit: 'g', target: 100 },
        { code: 'carbohydrates', amount: 0, unit: 'g', target: 250 },
        { code: 'fat', amount: 0, unit: 'g', target: 70 },
      ],
      water: { amountMl: 0, targetMl: 2500 },
    }))
    vi.spyOn(client, 'fetchWeightHistory').mockResolvedValue([])
    vi.spyOn(client, 'fetchGoals').mockResolvedValue([])
    vi.spyOn(client, 'fetchWellnessSummary').mockImplementation(async (date) => ({
      date,
      targets: { steps: 10000, activeMinutes: 45, sleepMin: 480 },
      sleep: null,
      activity: null,
      mood: null,
    }))
    vi.spyOn(client, 'fetchHealthDaily').mockResolvedValue({
      from: '2026-07-22',
      to: '2026-07-28',
      days: [],
    })
    vi.spyOn(client, 'fetchLatestVitals').mockResolvedValue([])
    vi.spyOn(client, 'fetchSleep').mockResolvedValue([])

    renderWithClient(<DashboardPage />)

    expect(await screen.findByText('No steps yet')).toBeInTheDocument()
    expect(screen.getByText("Log last night's sleep")).toBeInTheDocument()
    expect(screen.getByText('No reading')).toBeInTheDocument()
    expect(screen.getByText('No weigh-ins yet')).toBeInTheDocument()
    expect(screen.getByText(/Log meals to see vitamin and mineral highlights/i)).toBeInTheDocument()
    expect(screen.queryByLabelText('7-day steps trend')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Last night sleep stages breakdown')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Log sleep' }))
    expect(screen.getByRole('dialog', { name: 'Log sleep' })).toBeInTheDocument()
  })

  it('loads another day when a date in the week strip is clicked', async () => {
    vi.spyOn(client, 'fetchMe').mockResolvedValue(mockMe)
    const fetchSummary = vi.spyOn(client, 'fetchDiarySummary').mockImplementation(async (date) => ({
      date,
      totals: [
        {
          code: 'energy_kcal',
          amount: date === formatLocalDate() ? 1450 : 900,
          unit: 'kcal',
          target: 2100,
        },
        { code: 'protein', amount: 40, unit: 'g', target: 100 },
        { code: 'carbohydrates', amount: 100, unit: 'g', target: 250 },
        { code: 'fat', amount: 30, unit: 'g', target: 70 },
      ],
      water: { amountMl: 0, targetMl: 2500 },
    }))
    vi.spyOn(client, 'fetchWeightHistory').mockResolvedValue([])
    vi.spyOn(client, 'fetchGoals').mockResolvedValue([])
    vi.spyOn(client, 'fetchWellnessSummary').mockImplementation(async (date) => ({
      date,
      targets: { steps: 10000, activeMinutes: 45, sleepMin: 480 },
      sleep: null,
      activity: null,
      mood: null,
    }))
    vi.spyOn(client, 'fetchHealthDaily').mockResolvedValue({
      from: '2026-07-22',
      to: '2026-07-28',
      days: [],
    })
    vi.spyOn(client, 'fetchLatestVitals').mockResolvedValue([])
    vi.spyOn(client, 'fetchSleep').mockResolvedValue([])

    renderWithClient(<DashboardPage />)

    expect(await screen.findByRole('heading', { name: 'Nutrition' })).toBeInTheDocument()
    const otherDay = screen
      .getAllByRole('button')
      .find((button) => button.getAttribute('aria-pressed') === 'false')
    expect(otherDay).toBeTruthy()
    fireEvent.click(otherDay!)

    await waitFor(() => {
      expect(fetchSummary.mock.calls.length).toBeGreaterThan(1)
    })
    expect(await screen.findByText(/1[,.]?200/)).toBeInTheDocument()
  })

  it('fills calorie and macro goals from fetchGoals when summary targets are null', async () => {
    vi.spyOn(client, 'fetchMe').mockResolvedValue(mockMe)
    vi.spyOn(client, 'fetchDiarySummary').mockImplementation(async (date) => ({
      date,
      totals: [
        { code: 'energy_kcal', amount: 2333, unit: 'kcal', target: null },
        { code: 'protein', amount: 233, unit: 'g', target: null },
        { code: 'carbohydrates', amount: 23, unit: 'g', target: null },
        { code: 'fat', amount: 223, unit: 'g', target: null },
      ],
      water: { amountMl: 0, targetMl: null },
    }))
    vi.spyOn(client, 'fetchWeightHistory').mockResolvedValue([])
    vi.spyOn(client, 'fetchWellnessSummary').mockImplementation(async (date) => ({
      date,
      targets: { steps: 10000, activeMinutes: 45, sleepMin: 480 },
      sleep: null,
      activity: null,
      mood: null,
    }))
    vi.spyOn(client, 'fetchHealthDaily').mockResolvedValue({
      from: '2026-07-22',
      to: '2026-07-28',
      days: [],
    })
    vi.spyOn(client, 'fetchLatestVitals').mockResolvedValue([])
    vi.spyOn(client, 'fetchSleep').mockResolvedValue([])
    vi.spyOn(client, 'fetchGoals').mockResolvedValue([
      {
        nutrientCode: 'energy_kcal',
        dailyTarget: 2100,
        unit: 'kcal',
        origin: 'COMPUTED',
        computedAt: '2026-07-21T00:00:00Z',
      },
      {
        nutrientCode: 'protein',
        dailyTarget: 100,
        unit: 'g',
        origin: 'COMPUTED',
        computedAt: '2026-07-21T00:00:00Z',
      },
      {
        nutrientCode: 'carbohydrates',
        dailyTarget: 250,
        unit: 'g',
        origin: 'COMPUTED',
        computedAt: '2026-07-21T00:00:00Z',
      },
      {
        nutrientCode: 'fat',
        dailyTarget: 70,
        unit: 'g',
        origin: 'COMPUTED',
        computedAt: '2026-07-21T00:00:00Z',
      },
    ])

    renderWithClient(<DashboardPage />)

    expect(await screen.findByText('0')).toBeInTheDocument()
    expect(screen.getAllByText('0g left').length).toBeGreaterThanOrEqual(2)
    expect(screen.getByText('227g left')).toBeInTheDocument()
  })
})

function renderWithClient(children: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <MemoryRouter>
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    </MemoryRouter>,
  )
}
