import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  fetchDiarySummary,
  fetchGoals,
  fetchHealthDaily,
  fetchLatestVitals,
  fetchMe,
  fetchSleep,
  fetchWeightHistory,
  fetchWellnessSummary,
} from '../api/client'
import { formatLocalDate, shiftLocalDate } from '../diary/formatDay'
import { mergeSummaryWithGoals } from '../diary/mergeSummaryGoals'
import { dayList } from '../health/trends'
import { typeAccessState, useHealthAccess } from '../health/useHealthAccess'
import DashboardView from '../screens/DashboardView'
import { extractSleepStages, pickSleepSessionForDate } from '../wellness/formatWellness'
import QuickLogSheet, { type QuickLogAction } from '../wellness/QuickLogSheet'

export default function DashboardPage() {
  const [selectedDate, setSelectedDate] = useState(() => formatLocalDate())
  const [quickLogAction, setQuickLogAction] = useState<QuickLogAction | null>(null)
  const access = useHealthAccess()

  const stepsFrom = shiftLocalDate(selectedDate, -6)
  const sleepFrom = shiftLocalDate(selectedDate, -1)
  const stepsAllowed = typeAccessState(access.data, 'STEPS') === null
  const sleepAllowed = typeAccessState(access.data, 'SLEEP_SESSION') === null
  const rhrAllowed = typeAccessState(access.data, 'RESTING_HEART_RATE') === null
  const hrvAllowed = typeAccessState(access.data, 'HRV_RMSSD') === null

  const meQuery = useQuery({
    queryKey: ['me'],
    queryFn: fetchMe,
  })
  const summaryQuery = useQuery({
    queryKey: ['diary-summary', selectedDate],
    queryFn: () => fetchDiarySummary(selectedDate),
  })
  const goalsQuery = useQuery({
    queryKey: ['goals'],
    queryFn: fetchGoals,
  })
  const weightQuery = useQuery({
    queryKey: ['weight-history'],
    queryFn: () => fetchWeightHistory(),
  })
  const wellnessQuery = useQuery({
    queryKey: ['wellness-summary', selectedDate],
    queryFn: () => fetchWellnessSummary(selectedDate),
  })
  const steps7dQuery = useQuery({
    queryKey: ['health', 'daily', '7d', stepsFrom, selectedDate],
    queryFn: () => fetchHealthDaily({ from: stepsFrom, to: selectedDate, metrics: ['STEPS'] }),
    enabled: stepsAllowed,
  })
  const latestVitalsQuery = useQuery({
    queryKey: ['health', 'vitals', 'latest'],
    queryFn: fetchLatestVitals,
    enabled: rhrAllowed || hrvAllowed,
  })
  const sleepSessionQuery = useQuery({
    queryKey: ['health', 'sleep', selectedDate],
    queryFn: () => fetchSleep({ from: sleepFrom, to: selectedDate }),
    enabled: sleepAllowed,
  })

  const stepsByDate = new Map(
    (steps7dQuery.data?.days ?? []).map((day) => [day.date, day.metrics.STEPS?.sum ?? null]),
  )
  const stepsTrend = stepsAllowed
    ? dayList(stepsFrom, selectedDate)
        .map((date) => stepsByDate.get(date) ?? null)
        .filter((value): value is number => typeof value === 'number')
    : []
  const healthStepsToday = stepsAllowed ? (stepsByDate.get(selectedDate) ?? null) : null

  const restingHrBpm = rhrAllowed
    ? (latestVitalsQuery.data?.find((item) => item.recordType === 'RESTING_HEART_RATE')?.value ?? null)
    : null
  const hrvMs = hrvAllowed
    ? (latestVitalsQuery.data?.find((item) => item.recordType === 'HRV_RMSSD')?.value ?? null)
    : null

  const healthSleepSession = sleepAllowed
    ? pickSleepSessionForDate(sleepSessionQuery.data, selectedDate)
    : null
  const sleepStages = extractSleepStages(healthSleepSession)

  return (
    <>
      {(meQuery.isLoading || summaryQuery.isLoading || goalsQuery.isLoading || weightQuery.isLoading) && (
        <p className="mobile-page">Loading dashboard…</p>
      )}
      {[meQuery.error, summaryQuery.error, goalsQuery.error, weightQuery.error]
        .filter(Boolean)
        .map((error, index) => (
          <p className="error mobile-page" key={index}>
            {(error as Error).message}
          </p>
        ))}
      {summaryQuery.data && !goalsQuery.isLoading && (
        <DashboardView
          me={meQuery.data ?? null}
          summary={mergeSummaryWithGoals(
            { ...summaryQuery.data, date: selectedDate },
            goalsQuery.data,
          )}
          weightHistory={weightQuery.data ?? []}
          wellness={wellnessQuery.data ?? null}
          stepsTrend={stepsTrend}
          healthStepsToday={healthStepsToday}
          restingHrBpm={restingHrBpm}
          hrvMs={hrvMs}
          sleepStages={sleepStages}
          healthSleepDurationMin={healthSleepSession?.durationMinutes ?? null}
          selectedDate={selectedDate}
          onSelectDate={setSelectedDate}
          onOpenQuickLog={(action) => setQuickLogAction(action)}
        />
      )}
      <QuickLogSheet
        open={quickLogAction !== null}
        initialAction={quickLogAction ?? 'menu'}
        selectedDate={selectedDate}
        onClose={() => setQuickLogAction(null)}
      />
    </>
  )
}
