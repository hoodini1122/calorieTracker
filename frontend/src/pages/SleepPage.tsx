import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { deleteSleep, fetchDiarySleep, fetchWellnessSummary } from '../api/client'
import { formatDiaryDayLabel, formatLocalDate } from '../diary/formatDay'
import { DashboardCard, MetricCard } from '../ui/Card'
import { IconMoon } from '../ui/Icons'
import { MacroMiniRing, RangeBandBar } from '../ui/MiniCharts'
import {
  buildWeekStrip,
  formatDuration,
  formatTimeShort,
  sleepQualityLabel,
} from '../wellness/formatWellness'
import QuickLogSheet from '../wellness/QuickLogSheet'

export default function SleepPage() {
  const [selectedDate, setSelectedDate] = useState(() => formatLocalDate())
  const [quickLogOpen, setQuickLogOpen] = useState(false)
  const queryClient = useQueryClient()
  const today = formatLocalDate()
  const weekDays = buildWeekStrip(selectedDate, (iso) => formatDiaryDayLabel(iso, today))

  const wellnessQuery = useQuery({
    queryKey: ['wellness-summary', selectedDate],
    queryFn: () => fetchWellnessSummary(selectedDate),
  })
  const sleepLogsQuery = useQuery({
    queryKey: ['sleep-logs', selectedDate],
    queryFn: () => fetchDiarySleep(selectedDate),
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
  const debtMin = sleep ? Math.max(0, targetMin - sleep.durationMin) : null
  const errors = [wellnessQuery.error, sleepLogsQuery.error, removeSleep.error].filter(Boolean)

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

      {sleep && (
        <>
          <div className="wellness-metric-grid" aria-label="Sleep metrics">
            <MetricCard label="Goal progress" value={`${goalPercent}%`} tone="sleep" />
            <MetricCard
              label="Sleep debt"
              value={debtMin === 0 ? 'None' : formatDuration(debtMin ?? 0)}
              tone={debtMin != null && debtMin > 60 ? 'fat' : 'sleep'}
            />
          </div>

          <DashboardCard density="insight" title="Target progress" eyebrow={`Goal ${formatDuration(targetMin)}`}>
            <RangeBandBar
              label="Sleep duration goal"
              valueLabel={`${goalPercent}%`}
              percent={goalPercent}
              tone="sleep"
            />
          </DashboardCard>
        </>
      )}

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
                    {entry.note ? ` · ${entry.note}` : ''}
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
