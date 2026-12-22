import { useState } from 'react'
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  deleteSleep,
  fetchDiarySleep,
  fetchSleep,
  fetchWellnessSummary,
} from '../api/client'
import { formatDiaryDayLabel, formatLocalDate, shiftLocalDate } from '../diary/formatDay'
import { degradedCopy } from '../health/healthView'
import { dayList } from '../health/trends'
import { typeAccessState, useHealthAccess } from '../health/useHealthAccess'
import { DashboardCard, MetricCard } from '../ui/Card'
import { IconMoon } from '../ui/Icons'
import {
  MacroMiniRing,
  RangeBandBar,
  SleepStagesBar,
  Sparkline,
} from '../ui/MiniCharts'
import {
  buildWeekStrip,
  extractSleepStages,
  formatDuration,
  formatTimeShort,
  pickSleepSessionForDate,
  sleepQualityLabel,
} from '../wellness/formatWellness'
import QuickLogSheet from '../wellness/QuickLogSheet'
import { LOAD_ERROR_COPY } from './health/HealthCard'

function scheduleConsistencyLabel(score: number): string {
  if (score >= 80) return 'Consistent'
  if (score >= 60) return 'Moderate'
  return 'Irregular'
}

export default function SleepPage() {
  const [selectedDate, setSelectedDate] = useState(() => formatLocalDate())
  const [quickLogOpen, setQuickLogOpen] = useState(false)
  const queryClient = useQueryClient()
  const access = useHealthAccess()
  const today = formatLocalDate()
  const weekDays = buildWeekStrip(selectedDate, (iso) => formatDiaryDayLabel(iso, today))
  const sevenNightFrom = shiftLocalDate(selectedDate, -6)
  const sevenNightDates = dayList(sevenNightFrom, selectedDate)
  const sleepAccess = typeAccessState(access.data, 'SLEEP_SESSION')
  const sleepAllowed = sleepAccess === null

  const wellnessQuery = useQuery({
    queryKey: ['wellness-summary', selectedDate],
    queryFn: () => fetchWellnessSummary(selectedDate),
  })
  const sleepLogsQuery = useQuery({
    queryKey: ['sleep-logs', selectedDate],
    queryFn: () => fetchDiarySleep(selectedDate),
  })
  const healthSleepQuery = useQuery({
    queryKey: ['health', 'sleep', '7d', sevenNightFrom, selectedDate],
    queryFn: () => fetchSleep({ from: sevenNightFrom, to: selectedDate }),
    enabled: sleepAllowed,
  })
  const sevenNightWellnessQueries = useQueries({
    queries: sevenNightDates.map((date) => ({
      queryKey: ['wellness-summary', date],
      queryFn: () => fetchWellnessSummary(date),
      enabled: date !== selectedDate,
    })),
  })

  const removeSleep = useMutation({
    mutationFn: deleteSleep,
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['sleep-logs', selectedDate] }),
        queryClient.invalidateQueries({ queryKey: ['wellness-summary', selectedDate] }),
      ])
    },
  })

  const wellness = wellnessQuery.data ?? null
  const targetMin = wellness?.targets.sleepMin ?? 480
  const sleep = wellness?.sleep ?? null
  const logs = sleepLogsQuery.data ?? []
  const goalPercent = sleep ? Math.min(100, Math.round((sleep.durationMin / targetMin) * 100)) : 0
  const debtMin = wellness?.sleepDebtMin ?? null
  const scheduleScore = wellness?.scheduleScore ?? null
  const errors = [wellnessQuery.error, sleepLogsQuery.error, removeSleep.error].filter(Boolean)

  // Selected night Health Connect session and stages.
  const selectedSession = sleepAllowed
    ? pickSleepSessionForDate(healthSleepQuery.data, selectedDate)
    : null
  const sleepStages = extractSleepStages(selectedSession)
  const awakeMin = selectedSession?.awakeMinutes ?? 0
  const selectedDurationMin = sleep?.durationMin ?? selectedSession?.durationMinutes ?? null
  const timeInBedMin = selectedDurationMin != null ? selectedDurationMin + Math.max(0, awakeMin) : null

  // Build 7-night duration & quality arrays (gaps skipped, never fabricated as zero).
  const wellnessByDate = new Map(
    sevenNightDates.map((date, idx) => [
      date,
      date === selectedDate ? wellnessQuery.data : sevenNightWellnessQueries[idx]?.data,
    ]),
  )
  const durationTrend: number[] = []
  const qualityTrend: number[] = []
  for (const date of sevenNightDates) {
    const daySleep = wellnessByDate.get(date)?.sleep
    const session = sleepAllowed ? pickSleepSessionForDate(healthSleepQuery.data, date) : null
    const duration = daySleep?.durationMin ?? session?.durationMinutes ?? null
    if (duration != null && duration > 0) {
      durationTrend.push(duration)
    }
    if (daySleep?.qualityScore != null) {
      qualityTrend.push(daySleep.qualityScore)
    }
  }
  const avgDurationMin =
    durationTrend.length > 0
      ? Math.round(durationTrend.reduce((sum, v) => sum + v, 0) / durationTrend.length)
      : null
  const avgQuality =
    qualityTrend.length > 0
      ? Math.round(qualityTrend.reduce((sum, v) => sum + v, 0) / qualityTrend.length)
      : null
  const sevenNightTrendsLoading =
    wellnessQuery.isLoading ||
    sevenNightWellnessQueries.some((q) => q.isLoading) ||
    (sleepAllowed && healthSleepQuery.isLoading)

  const sleepAccessCopy = sleepAccess ? degradedCopy(sleepAccess) : null

  return (
    <main className="mobile-page wellness-domain-page">
      <header className="screen-header">
        <div>
          <h1>Sleep</h1>
          <p>{formatDiaryDayLabel(selectedDate, today)}</p>
        </div>
        <button
          type="button"
          className="btn btn-primary btn-compact"
          onClick={() => setQuickLogOpen(true)}
        >
          Log sleep
        </button>
      </header>

      <div className="day-strip" role="group" aria-label="Last 7 nights">
        {weekDays.map((day) => (
          <button
            key={day.iso}
            type="button"
            className={`day-strip-item${day.active ? ' is-active' : ''}`}
            aria-current={day.active ? 'date' : undefined}
            aria-label={day.accessibleLabel}
            aria-pressed={day.active}
            onClick={() => setSelectedDate(day.iso)}
          >
            <span className="day-strip-weekday">{day.weekday}</span>
            <span className="day-strip-date">{day.day}</span>
          </button>
        ))}
      </div>

      {errors.map((error, index) => (
        <p className="error" key={index}>
          {(error as Error).message}
        </p>
      ))}

      <DashboardCard density="hero" title="Sleep duration" eyebrow="Night summary">
        {sleep ? (
          <div className="wellness-hero-split">
            <div>
              <p className="wellness-hero-value">{formatDuration(sleep.durationMin)}</p>
              <p className="wellness-hero-sub">
                Target {formatDuration(targetMin)} ·{' '}
                {sleep.qualityLabel || sleepQualityLabel(sleep.qualityScore)}
              </p>
              <div className="wellness-meta-row">
                <span className="wellness-meta-chip wellness-meta-chip-sleep">
                  Bedtime {sleep.bedtime}
                </span>
                <span className="wellness-meta-chip wellness-meta-chip-sleep">
                  Wake {sleep.wakeTime}
                </span>
              </div>
            </div>
            <MacroMiniRing
              label={
                sleep.qualityScore != null
                  ? `Quality · ${sleep.qualityLabel || sleepQualityLabel(sleep.qualityScore)}`
                  : 'Sleep goal'
              }
              value={sleep.qualityScore != null ? `${sleep.qualityScore}` : `${goalPercent}%`}
              percent={sleep.qualityScore ?? goalPercent}
              tone="sleep"
            />
          </div>
        ) : (
          <div className="wellness-empty-inline">
            <div>
              <p className="wellness-empty-title">Log last night&apos;s sleep</p>
              <p className="wellness-empty-copy">
                Add bedtime and wake time to track duration and recovery.
              </p>
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-compact"
              onClick={() => setQuickLogOpen(true)}
            >
              Log sleep
            </button>
          </div>
        )}
      </DashboardCard>

      <DashboardCard
        density="insight"
        icon={
          <span className="card-icon card-icon-sleep" aria-hidden="true">
            <IconMoon />
          </span>
        }
        title="Sleep stages"
        eyebrow="Optional breakdown"
      >
        {sleepAccessCopy && <p className="product-meta">{sleepAccessCopy}</p>}
        {sleepAllowed && healthSleepQuery.isLoading && (
          <p className="product-meta">Loading…</p>
        )}
        {sleepAllowed && healthSleepQuery.isError && (
          <>
            <p className="error">{LOAD_ERROR_COPY}</p>
            <p>
              <button
                type="button"
                className="button-secondary"
                onClick={() => void healthSleepQuery.refetch()}
              >
                Try again
              </button>
            </p>
          </>
        )}
        {sleepAllowed && !healthSleepQuery.isLoading && !healthSleepQuery.isError && (
          sleepStages ? (
            <SleepStagesBar label="Sleep stages" stages={sleepStages} />
          ) : (
            <p className="empty-copy">No sleep stage data recorded for this night.</p>
          )
        )}
      </DashboardCard>

      <div className="wellness-metric-grid-3" aria-label="Sleep metrics">
        <MetricCard
          label="Time in bed"
          value={timeInBedMin != null ? formatDuration(timeInBedMin) : '—'}
          tone="sleep"
        />
        <MetricCard
          label="7-night avg"
          value={avgDurationMin != null ? formatDuration(avgDurationMin) : '—'}
          tone="sleep"
        />
        <MetricCard
          label="Sleep debt"
          value={
            debtMin == null
              ? '—'
              : debtMin === 0
                ? 'None'
                : formatDuration(debtMin)
          }
          tone={debtMin != null && debtMin > 60 ? 'fat' : 'sleep'}
        />
      </div>

      {sleep && (
        <DashboardCard
          density="insight"
          title="Target progress"
          eyebrow={`Goal ${formatDuration(targetMin)}`}
        >
          <RangeBandBar
            label="Sleep duration goal"
            valueLabel={`${goalPercent}%`}
            percent={goalPercent}
            tone="sleep"
          />
        </DashboardCard>
      )}

      <DashboardCard
        density="insight"
        title="Schedule consistency"
        eyebrow={scheduleScore != null ? scheduleConsistencyLabel(scheduleScore) : 'Target window'}
      >
        {scheduleScore != null ? (
          <>
            <RangeBandBar
              label="Schedule consistency"
              valueLabel={`${scheduleScore} / 100`}
              percent={scheduleScore}
              tone="sleep"
            />
            <p className="product-meta">
              Based on bedtime and wake-time regularity over the last 7 nights.
            </p>
          </>
        ) : (
          <p className="empty-copy">
            Log at least 2 nights of sleep to see your schedule consistency score.
          </p>
        )}
      </DashboardCard>

      <DashboardCard
        density="insight"
        title="7-night trends"
        eyebrow={avgQuality != null ? `Avg quality ${avgQuality} / 100` : 'No quality scores yet'}
      >
        {sevenNightTrendsLoading ? (
          <p className="product-meta">Loading…</p>
        ) : (
          <div className="wellness-metric-grid">
            <div>
              <p className="card-eyebrow">Quality score</p>
              {qualityTrend.length > 0 ? (
                <Sparkline
                  label="7-night sleep quality trend"
                  points={qualityTrend}
                  tone="sleep"
                />
              ) : (
                <p className="empty-copy">No quality scores recorded in the last 7 nights.</p>
              )}
            </div>
            <div>
              <p className="card-eyebrow">Duration</p>
              {durationTrend.length > 0 ? (
                <Sparkline
                  label="7-night sleep duration trend"
                  points={durationTrend}
                  tone="sleep"
                />
              ) : (
                <p className="empty-copy">No sleep durations recorded in the last 7 nights.</p>
              )}
            </div>
          </div>
        )}
      </DashboardCard>

      <DashboardCard
        density="insight"
        icon={
          <span className="card-icon card-icon-sleep" aria-hidden="true">
            <IconMoon />
          </span>
        }
        title="Sleep entries"
        eyebrow="Wake-date log"
      >
        {logs.length > 0 ? (
          <ul className="wellness-log-list" aria-label="Sleep logs">
            {logs.map((entry) => (
              <li key={entry.id} className="wellness-log-row">
                <div>
                  <strong>{formatDuration(entry.durationMin)}</strong>
                  {entry.qualityScore != null ? ` · Quality ${entry.qualityScore}` : ''}{' '}
                  {entry.source === 'HEALTH_CONNECT' && (
                    <span className="wellness-source-badge">Health Connect</span>
                  )}
                  <p className="wellness-log-time">
                    {formatTimeShort(entry.startedAt)} → {formatTimeShort(entry.endedAt)}
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary btn-compact"
                  onClick={() => removeSleep.mutate(entry.id)}
                >
                  Delete
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="empty-copy">No sleep logs recorded for this date yet.</p>
        )}
      </DashboardCard>

      <QuickLogSheet
        open={quickLogOpen}
        initialAction="sleep"
        selectedDate={selectedDate}
        onClose={() => setQuickLogOpen(false)}
      />
    </main>
  )
}
