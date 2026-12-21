import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  fetchDiarySummary,
  fetchGoals,
  fetchMe,
  fetchWeightHistory,
  fetchWellnessSummary,
} from '../api/client'
import { formatLocalDate } from '../diary/formatDay'
import { mergeSummaryWithGoals } from '../diary/mergeSummaryGoals'
import DashboardView from '../screens/DashboardView'
import QuickLogSheet, { type QuickLogAction } from '../wellness/QuickLogSheet'

export default function DashboardPage() {
  const [selectedDate, setSelectedDate] = useState(() => formatLocalDate())
  const [quickLogAction, setQuickLogAction] = useState<QuickLogAction | null>(null)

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
