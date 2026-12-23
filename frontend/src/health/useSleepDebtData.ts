import { useQueries, useQuery } from '@tanstack/react-query'
import { fetchDiarySleep, fetchSleepNights, type SleepLog, type V5SleepNight } from '../api/client'
import { shiftLocalDate } from '../diary/formatDay'
import { computeSleepDebt, type SleepDebtResult } from './sleepStats'
import { dayList } from './trends'

export function longestManualSleepMin(logs: SleepLog[] | undefined): number | null {
  if (!logs || logs.length === 0) return null
  const manual = logs.filter((l) => l.source !== 'HEALTH_CONNECT' && Number.isFinite(l.durationMin) && l.durationMin > 0)
  if (manual.length === 0) return null
  return Math.max(...manual.map((l) => l.durationMin))
}

export function useSleepDebtData(date: string, targetMin: number | null) {
  const from = shiftLocalDate(date, -6)
  const dates7 = dayList(from, date)

  const nightsQuery = useQuery({
    queryKey: ['health', 'v5', 'sleep-nights', from, date],
    queryFn: () => fetchSleepNights({ from, to: date }),
  })

  const hcByDate = new Map<string, V5SleepNight | null>(
    (nightsQuery.data ?? []).map((d) => [d.wakeDate, d.night]),
  )

  const missingDates = nightsQuery.isSuccess
    ? dates7.filter((d) => !hcByDate.get(d))
    : []

  const manualQueries = useQueries({
    queries: missingDates.map((d) => ({
      queryKey: ['sleep-logs', d],
      queryFn: () => fetchDiarySleep(d),
    })),
  })

  const manualLoading = manualQueries.some((q) => q.isLoading)
  const manualError = manualQueries.some((q) => q.isError)
  const manualByDate = new Map<string, number | null>()
  missingDates.forEach((d, idx) => {
    manualByDate.set(d, longestManualSleepMin(manualQueries[idx]?.data))
  })

  const debt: SleepDebtResult | null =
    nightsQuery.data && !manualLoading && !manualError && targetMin != null && targetMin > 0
      ? computeSleepDebt(dates7, hcByDate, manualByDate, targetMin)
      : null

  function refetchAll() {
    void nightsQuery.refetch()
    manualQueries.forEach((q) => {
      if (q.isError) void q.refetch()
    })
  }

  return {
    from,
    dates7,
    nightsQuery,
    manualLoading,
    manualError,
    hcByDate,
    manualByDate,
    debt,
    refetchAll,
  }
}
