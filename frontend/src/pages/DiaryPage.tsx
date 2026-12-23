import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useLocation, useSearchParams } from 'react-router-dom'
import {
  deleteDiaryEntry,
  fetchDiaryEntries,
  fetchDiarySummary,
  fetchGoals,
  fetchWater,
  fetchWeightHistory,
  type DiaryEntry,
} from '../api/client'
import { formatDiaryDayLabel, formatLocalDate } from '../diary/formatDay'
import { mergeSummaryWithGoals } from '../diary/mergeSummaryGoals'
import DiaryView from '../screens/DiaryView'

interface DiaryLocationState {
  addedEntry?: DiaryEntry
  restoreDate?: string
}

export default function DiaryPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const location = useLocation()
  const locState = (location.state ?? null) as DiaryLocationState | null
  const [selectedDate, setSelectedDate] = useState(
    () => searchParams.get('date') || locState?.restoreDate || formatLocalDate(),
  )
  const [undoEntry, setUndoEntry] = useState<DiaryEntry | null>(
    () => locState?.addedEntry ?? null,
  )
  const queryClient = useQueryClient()

  useEffect(() => {
    if (locState?.addedEntry) {
      setUndoEntry(locState.addedEntry)
    }
    if (locState?.restoreDate) {
      setSelectedDate(locState.restoreDate)
    }
  }, [locState?.addedEntry?.id, locState?.restoreDate])

  function changeDate(nextDate: string) {
    setSelectedDate(nextDate)
    const next = new URLSearchParams(searchParams)
    next.set('date', nextDate)
    setSearchParams(next, { replace: true })
  }

  const summaryQuery = useQuery({
    queryKey: ['diary-summary', selectedDate],
    queryFn: () => fetchDiarySummary(selectedDate),
  })
  const goalsQuery = useQuery({
    queryKey: ['goals'],
    queryFn: fetchGoals,
  })
  const entriesQuery = useQuery({
    queryKey: ['diary-entries', selectedDate],
    queryFn: () => fetchDiaryEntries(selectedDate),
  })
  const waterQuery = useQuery({
    queryKey: ['diary-water', selectedDate],
    queryFn: () => fetchWater(selectedDate),
  })
  const weightQuery = useQuery({
    queryKey: ['weight-history'],
    queryFn: () => fetchWeightHistory(),
  })

  const removeEntry = useMutation({
    mutationFn: (id: string) => deleteDiaryEntry(id),
    onSuccess: async (_res, deletedId) => {
      if (undoEntry?.id === deletedId) {
        setUndoEntry(null)
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['diary-summary', selectedDate] }),
        queryClient.invalidateQueries({ queryKey: ['diary-entries', selectedDate] }),
        queryClient.invalidateQueries({ queryKey: ['diary-summary'] }),
      ])
    },
  })

  const summary = summaryQuery.data
  const entries = entriesQuery.data ?? []
  const waterLogs = waterQuery.data ?? []
  const weights = weightQuery.data ?? []
  const errors = [
    summaryQuery.error,
    goalsQuery.error,
    entriesQuery.error,
    waterQuery.error,
    weightQuery.error,
    removeEntry.error,
  ].filter(Boolean)

  if (!summary) {
    return (
      <main className="v5-nutrition-page v5-domain-nutrition">
        {(summaryQuery.isLoading || entriesQuery.isLoading || waterQuery.isLoading || weightQuery.isLoading) && (
          <p style={{ paddingTop: 24 }}>Loading diary…</p>
        )}
        {errors.map((error, index) => (
          <p className="error" key={index}>
            {(error as Error).message}
          </p>
        ))}
      </main>
    )
  }

  return (
    <DiaryView
      selectedDate={selectedDate}
      selectedDateLabel={formatDiaryDayLabel(selectedDate)}
      summary={mergeSummaryWithGoals(summary, goalsQuery.data)}
      entries={entries}
      waterLogs={waterLogs}
      weightHistory={weights}
      undoEntry={undoEntry}
      undoPending={removeEntry.isPending}
      onUndo={() => {
        if (undoEntry && !removeEntry.isPending) {
          removeEntry.mutate(undoEntry.id)
        }
      }}
      onSelectDate={changeDate}
      onDeleteEntry={(id) => removeEntry.mutate(id)}
    />
  )
}
