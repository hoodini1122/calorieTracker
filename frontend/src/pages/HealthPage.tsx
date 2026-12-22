import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import {
  fetchHealthDaily,
  fetchLatestVitals,
  fetchMe,
  fetchMood,
  fetchSleep,
  fetchVitals,
  fetchWater,
  fetchWeightHistory,
  fetchWellnessSummary,
  type HealthSleepSession,
} from '../api/client'
import { formatDiaryDayLabel, formatLocalDate, shiftLocalDate } from '../diary/formatDay'
import {
  buildWeightTrendAxisLabels,
  buildWeightTrendSeries,
} from '../diary/nutritionDashboard'
import {
  degradedCopy,
  formatMetric,
  healthConnectCta,
  queryCardState,
  type CardState,
} from '../health/healthView'
import PendingResetNotice from '../health/PendingResetNotice'
import { dayList } from '../health/trends'
import { isWebReadOnly, typeAccessState, useHealthAccess } from '../health/useHealthAccess'
import { DashboardCard, MetricCard } from '../ui/Card'
import {
  IconBolt,
  IconDroplet,
  IconFootsteps,
  IconHeart,
  IconScale,
  IconSmile,
} from '../ui/Icons'
import {
  MacroMiniRing,
  RangeBandBar,
  SleepStagesBar,
  Sparkline,
  WeightTrendChart,
} from '../ui/MiniCharts'
import {
  buildWeekStrip,
  computeBmi,
  extractSleepStages,
  formatInt,
  moodLabelForScore,
} from '../wellness/formatWellness'
import { HealthCard, LOAD_ERROR_COPY } from './health/HealthCard'

const DEFAULT_STEPS_TARGET = 10000
const DEFAULT_ACTIVE_TARGET = 45
const DEFAULT_WATER_TARGET_ML = 2500

function stepsState(summary: { sum: number } | null | undefined): CardState {
  return formatMetric(summary ? summary.sum : null)
}

function sleepState(sessions: HealthSleepSession[] | undefined): CardState {
  const latest = sessions?.[sessions.length - 1]
  return formatMetric(latest?.durationMinutes ?? null, 'min')
}

function metricValueText(state: CardState): string {
  switch (state.kind) {
    case 'value':
      return state.text
    case 'zero':
      return '0'
    case 'loading':
      return '…'
    case 'error':
      return 'Error'
    default:
      return '—'
  }
}

export default function HealthPage() {
  const access = useHealthAccess()
  const today = formatLocalDate()
  const [selectedDate, setSelectedDate] = useState(today)
  const yesterday = shiftLocalDate(selectedDate, -1)
  const weekFrom = shiftLocalDate(selectedDate, -6)
  const weekDays = buildWeekStrip(selectedDate, (iso) => formatDiaryDayLabel(iso, today))

  const stepsAllowed = typeAccessState(access.data, 'STEPS') === null
  const sleepAllowed = typeAccessState(access.data, 'SLEEP_SESSION') === null
  const heartAllowed = typeAccessState(access.data, 'HEART_RATE') === null
  const rhrAllowed = typeAccessState(access.data, 'RESTING_HEART_RATE') === null
  const hrvAllowed = typeAccessState(access.data, 'HRV_RMSSD') === null

  // Primary daily Health Connect reads (declared first so each card's failure is isolated).
  const stepsQuery = useQuery({
    queryKey: ['health', 'daily', selectedDate],
    queryFn: () => fetchHealthDaily({ from: selectedDate, to: selectedDate, metrics: ['STEPS'] }),
    enabled: stepsAllowed,
  })
  const sleepQuery = useQuery({
    queryKey: ['health', 'sleep', yesterday, selectedDate],
    queryFn: () => fetchSleep({ from: yesterday, to: selectedDate }),
    enabled: sleepAllowed,
  })
  const vitalsQuery = useQuery({
    queryKey: ['health', 'vitals', 'latest'],
    queryFn: fetchLatestVitals,
    enabled: heartAllowed || rhrAllowed || hrvAllowed,
  })

  // 7-day sparkline reads from Health Connect endpoints.
  const stepsTrendQuery = useQuery({
    queryKey: ['health', 'daily', '7d', weekFrom, selectedDate],
    queryFn: () => fetchHealthDaily({ from: weekFrom, to: selectedDate, metrics: ['STEPS'] }),
    enabled: stepsAllowed,
  })
  const rhrTrendQuery = useQuery({
    queryKey: ['health', 'vitals', 'resting-hr-7d', weekFrom, selectedDate],
    queryFn: () =>
      fetchVitals({ type: 'RESTING_HEART_RATE', from: weekFrom, to: selectedDate }),
    enabled: rhrAllowed,
  })

  // Existing diary & profile APIs (read-only on /health).
  const wellnessQuery = useQuery({
    queryKey: ['wellness-summary', selectedDate],
    queryFn: () => fetchWellnessSummary(selectedDate),
  })
  const waterQuery = useQuery({
    queryKey: ['water', selectedDate],
    queryFn: () => fetchWater(selectedDate),
  })
  const moodQuery = useQuery({
    queryKey: ['mood', selectedDate],
    queryFn: () => fetchMood(selectedDate),
  })
  const weightQuery = useQuery({
    queryKey: ['weight-history'],
    queryFn: () => fetchWeightHistory(),
  })
  const meQuery = useQuery({
    queryKey: ['me'],
    queryFn: fetchMe,
  })

  const stepsDay =
    stepsQuery.data?.days.find((day) => day.date === selectedDate)?.metrics.STEPS ??
    stepsQuery.data?.days[0]?.metrics.STEPS
  const stepsCard =
    typeAccessState(access.data, 'STEPS') ?? queryCardState(stepsQuery, () => stepsState(stepsDay))
  const stepsTarget = wellnessQuery.data?.targets.steps ?? DEFAULT_STEPS_TARGET
  const stepsValue = stepsDay?.sum ?? null
  const stepsPercent =
    stepsValue != null && stepsTarget > 0
      ? Math.min(100, Math.round((stepsValue / stepsTarget) * 100))
      : 0
  const stepsRemaining = stepsValue != null ? Math.max(0, stepsTarget - stepsValue) : null

  const latestSleepSession = sleepQuery.data?.[sleepQuery.data.length - 1] ?? null
  const sleepCard =
    typeAccessState(access.data, 'SLEEP_SESSION') ??
    queryCardState(sleepQuery, () => sleepState(sleepQuery.data))
  const sleepStages = extractSleepStages(latestSleepSession)

  const heart = vitalsQuery.data?.find((item) => item.recordType === 'HEART_RATE')
  const rhr = vitalsQuery.data?.find((item) => item.recordType === 'RESTING_HEART_RATE')
  const hrv = vitalsQuery.data?.find((item) => item.recordType === 'HRV_RMSSD')

  const heartCard =
    typeAccessState(access.data, 'HEART_RATE') ??
    queryCardState(vitalsQuery, () => formatMetric(heart?.value ?? null, 'bpm'))
  const rhrCard =
    typeAccessState(access.data, 'RESTING_HEART_RATE') ??
    queryCardState(vitalsQuery, () => formatMetric(rhr?.value ?? null, 'bpm'))
  const hrvCard =
    typeAccessState(access.data, 'HRV_RMSSD') ??
    queryCardState(vitalsQuery, () => formatMetric(hrv?.value ?? null, 'ms'))

  // 7-day sparklines (gaps are skipped, never coerced to zero).
  const orderedDays = dayList(weekFrom, selectedDate)
  const stepsByDate = new Map(
    (stepsTrendQuery.data?.days ?? []).map((day) => [day.date, day.metrics.STEPS?.sum ?? null]),
  )
  const stepsSparkPoints = orderedDays
    .map((date) => stepsByDate.get(date) ?? null)
    .filter((value): value is number => typeof value === 'number')

  const rhrByDate = new Map<string, number[]>()
  for (const reading of rhrTrendQuery.data ?? []) {
    if (typeof reading.value !== 'number') continue
    const list = rhrByDate.get(reading.localDate) ?? []
    list.push(reading.value)
    rhrByDate.set(reading.localDate, list)
  }
  const rhrSparkPoints = orderedDays
    .map((date) => {
      const list = rhrByDate.get(date)
      return list && list.length > 0 ? list.reduce((sum, v) => sum + v, 0) / list.length : null
    })
    .filter((value): value is number => typeof value === 'number')

  // Secondary metric grid values.
  const activeTarget = wellnessQuery.data?.targets.activeMinutes ?? DEFAULT_ACTIVE_TARGET
  const activeMinutes = wellnessQuery.data?.activity?.activeMinutes ?? null
  const activePercent =
    activeMinutes != null && activeTarget > 0
      ? Math.min(100, Math.round((activeMinutes / activeTarget) * 100))
      : undefined
  const activeValue = wellnessQuery.isLoading
    ? '…'
    : wellnessQuery.isError
      ? 'Error'
      : activeMinutes != null
        ? `${activeMinutes} min`
        : '—'
  const activeLabel = wellnessQuery.isError
    ? 'Active minutes · Unavailable'
    : activeMinutes != null
      ? `Active minutes · of ${activeTarget} min`
      : 'Active minutes · Not logged'

  const waterLogs = waterQuery.data ?? []
  const hasWater = waterLogs.length > 0
  const waterTotalMl = waterLogs.reduce((sum, entry) => sum + entry.amountMl, 0)
  const waterPercent = hasWater
    ? Math.min(100, Math.round((waterTotalMl / DEFAULT_WATER_TARGET_ML) * 100))
    : undefined
  const waterValue = waterQuery.isLoading
    ? '…'
    : waterQuery.isError
      ? 'Error'
      : hasWater
        ? `${formatInt(waterTotalMl)} ml`
        : '—'
  const waterLabel = waterQuery.isError
    ? 'Water · Unavailable'
    : hasWater
      ? `Water · of ${formatInt(DEFAULT_WATER_TARGET_ML)} ml`
      : 'Water · Not logged'

  const weights = weightQuery.data ?? []
  const sortedWeights = [...weights].sort(
    (a, b) => new Date(a.measuredAt).getTime() - new Date(b.measuredAt).getTime(),
  )
  const latestWeight = sortedWeights.at(-1) ?? null
  const weightValue = weightQuery.isLoading
    ? '…'
    : weightQuery.isError
      ? 'Error'
      : latestWeight
        ? `${latestWeight.weightKg.toFixed(1)} kg`
        : '—'
  const weightLabel = weightQuery.isError
    ? 'Weight · Unavailable'
    : latestWeight
      ? 'Weight · Latest'
      : 'Weight · No weigh-in'

  const heightCm = meQuery.data?.heightCm ?? null
  const bmi = latestWeight ? computeBmi(latestWeight.weightKg, heightCm) : null
  const bmiValue =
    meQuery.isLoading || weightQuery.isLoading
      ? '…'
      : meQuery.isError || weightQuery.isError
        ? 'Error'
        : bmi ?? '—'
  const bmiLabel =
    meQuery.isError || weightQuery.isError
      ? 'BMI · Unavailable'
      : bmi != null && heightCm != null
        ? `BMI · ${heightCm} cm`
        : heightCm == null
          ? 'BMI · Add height in Settings'
          : 'BMI · No weigh-in'

  const weightTrendPoints = buildWeightTrendSeries(weights, { days: 30 })
  const weightDelta =
    weightTrendPoints.length > 1
      ? weightTrendPoints[weightTrendPoints.length - 1].weightKg - weightTrendPoints[0].weightKg
      : null
  const weightDeltaLabel =
    weightDelta == null
      ? 'Latest check-in'
      : weightDelta === 0
        ? 'Unchanged in 30 days'
        : `${weightDelta < 0 ? 'Down' : 'Up'} ${Math.abs(weightDelta).toFixed(1)} kg in 30 days`

  const moods = moodQuery.data ?? []
  const latestMood = [...moods]
    .sort((a, b) => new Date(a.loggedAt).getTime() - new Date(b.loggedAt).getTime())
    .at(-1)
  const moodValue = moodQuery.isLoading
    ? '…'
    : moodQuery.isError
      ? 'Error'
      : latestMood
        ? `${latestMood.score} / 5`
        : '—'
  const moodLabel = moodQuery.isError
    ? 'Mood · Unavailable'
    : latestMood
      ? `Mood · ${latestMood.label || moodLabelForScore(latestMood.score)}`
      : 'Mood · Not logged'

  const stepsCta = healthConnectCta(stepsCard)
  const rhrDegraded = degradedCopy(rhrCard)
  const hrvDegraded = degradedCopy(hrvCard)
  const stepsEmptyText =
    selectedDate === today ? 'No steps recorded today.' : 'No steps recorded for this day.'

  return (
    <main className="mobile-page wellness-domain-page health-page">
      <PendingResetNotice />

      <header className="screen-header">
        <div>
          <h1>Health</h1>
          <p>{formatDiaryDayLabel(selectedDate, today)}</p>
        </div>
        <span className="card-icon card-icon-health" aria-hidden="true">
          <IconHeart />
        </span>
      </header>

      <p className="product-meta">
        {isWebReadOnly(access.data)
          ? 'Read-only here. The data comes from the NutriTrack Android app on your phone and updates only when that app syncs.'
          : 'Read from Health Connect on this phone and synced to your account.'}
      </p>

      {access.isLoading && <p>Loading…</p>}
      {access.error && <p className="error">Could not check Health Connect on this phone.</p>}

      <div className="day-strip" role="group" aria-label="This week">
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

      {/* 1. Steps hero */}
      <DashboardCard density="hero" title="Steps" eyebrow="Movement">
        {stepsCard.kind === 'loading' && <p className="product-meta">Loading…</p>}
        {(stepsCard.kind === 'value' || stepsCard.kind === 'zero') && (
          <>
            <div className="wellness-hero-split">
              <div>
                <p className="wellness-hero-value">
                  {stepsCard.kind === 'zero' ? '0' : stepsCard.text}
                </p>
                <p className="wellness-hero-sub">
                  {stepsRemaining === 0
                    ? `Goal of ${formatInt(stepsTarget)} reached`
                    : `${formatInt(stepsRemaining ?? stepsTarget)} left of ${formatInt(stepsTarget)}`}
                </p>
                <div style={{ marginTop: '0.75rem' }}>
                  <RangeBandBar
                    label="Daily movement"
                    valueLabel={`${stepsPercent}%`}
                    percent={stepsPercent}
                    tone="health"
                  />
                </div>
              </div>
              <MacroMiniRing
                label="Steps goal"
                value={`${stepsPercent}%`}
                percent={stepsPercent}
                tone="health"
              />
            </div>
            <p className="product-meta">
              Day total, from Health Connect&apos;s own deduplicated totals.
            </p>
          </>
        )}
        {stepsCard.kind === 'empty' && (
          <>
            <p className="metric-value" aria-label="No data">
              —
            </p>
            <p className="product-meta">{stepsEmptyText}</p>
          </>
        )}
        {stepsCard.kind === 'error' && (
          <>
            <p className="error">{LOAD_ERROR_COPY}</p>
            <p>
              <button
                type="button"
                className="button-secondary"
                onClick={() => void stepsQuery.refetch()}
              >
                Try again
              </button>
            </p>
          </>
        )}
        {degradedCopy(stepsCard) && <p className="product-meta">{degradedCopy(stepsCard)}</p>}
        {stepsCta && (
          <p>
            <a className="button-secondary" href={stepsCta.href} target="_blank" rel="noreferrer">
              {stepsCta.label}
            </a>
          </p>
        )}
      </DashboardCard>

      {/* 2. Daily metric grid */}
      <div className="wellness-metric-grid" aria-label="Daily health metrics">
        <MetricCard
          label={activeLabel}
          value={activeValue}
          tone="activity"
          progress={activePercent}
          icon={<IconBolt />}
        />
        <MetricCard
          label={waterLabel}
          value={waterValue}
          tone="hydration"
          progress={waterPercent}
          icon={<IconDroplet />}
        />
        <MetricCard
          label={weightLabel}
          value={weightValue}
          tone="neutral"
          icon={<IconScale />}
        />
        <MetricCard
          label={bmiLabel}
          value={bmiValue}
          tone="health"
          icon={<IconFootsteps />}
        />
      </div>

      {/* 3. 30-day weight trend */}
      <DashboardCard
        density="insight"
        icon={
          <span className="card-icon card-icon-health" aria-hidden="true">
            <IconScale />
          </span>
        }
        title="Weight trend"
        eyebrow="30 days"
      >
        {weightQuery.isLoading && <p className="product-meta">Loading…</p>}
        {weightQuery.isError && (
          <>
            <p className="error">{LOAD_ERROR_COPY}</p>
            <p>
              <button
                type="button"
                className="button-secondary"
                onClick={() => void weightQuery.refetch()}
              >
                Try again
              </button>
            </p>
          </>
        )}
        {!weightQuery.isLoading && !weightQuery.isError && weightTrendPoints.length === 0 && (
          <p className="empty-copy">No weight entries in the last 30 days.</p>
        )}
        {!weightQuery.isLoading && !weightQuery.isError && weightTrendPoints.length > 0 && (
          <div className="weight-layout">
            <div className="weight-layout-meta">
              <p className="weight-value">
                {weightTrendPoints[weightTrendPoints.length - 1].weightKg.toFixed(1)} kg
              </p>
              <p className="weight-sub">{weightDeltaLabel}</p>
            </div>
            <div className="weight-chart">
              <WeightTrendChart
                label="Weight trend"
                points={weightTrendPoints}
                xLabels={buildWeightTrendAxisLabels()}
              />
            </div>
          </div>
        )}
      </DashboardCard>

      {/* 4. Biometrics & 7-day sparklines */}
      <DashboardCard
        density="insight"
        icon={
          <span className="card-icon card-icon-health" aria-hidden="true">
            <IconHeart />
          </span>
        }
        title="Optional biometrics"
        eyebrow="Wearable & check-in"
        action={
          <Link className="card-action card-action-health" to="/health/vitals">
            Vitals
          </Link>
        }
      >
        <div className="wellness-metric-grid-3">
          <MetricCard
            label={
              rhrCard.kind === 'denied'
                ? 'Resting HR · Not shared'
                : rhrDegraded
                  ? 'Resting HR · Unavailable'
                  : 'Resting HR'
            }
            value={metricValueText(rhrCard)}
            tone="health"
            icon={<IconHeart />}
          />
          <MetricCard
            label={
              hrvCard.kind === 'denied'
                ? 'HRV · Not shared'
                : hrvDegraded
                  ? 'HRV · Unavailable'
                  : 'HRV'
            }
            value={metricValueText(hrvCard)}
            tone="activity"
          />
          <MetricCard
            label={moodLabel}
            value={moodValue}
            tone="neutral"
            icon={<IconSmile />}
          />
        </div>

        {(rhrDegraded || hrvDegraded) && (
          <p className="product-meta">{rhrDegraded ?? hrvDegraded}</p>
        )}
        {vitalsQuery.isError && (rhrAllowed || hrvAllowed) && (
          <>
            <p className="error">{LOAD_ERROR_COPY}</p>
            <p>
              <button
                type="button"
                className="button-secondary"
                onClick={() => void vitalsQuery.refetch()}
              >
                Try again
              </button>
            </p>
          </>
        )}

        <div className="wellness-metric-grid" style={{ marginTop: '0.75rem' }}>
          <div>
            <p className="card-eyebrow">7-day steps</p>
            {stepsCard.kind === 'denied' ||
            stepsCard.kind === 'install_required' ||
            stepsCard.kind === 'update_required' ||
            stepsCard.kind === 'unsupported' ||
            stepsCard.kind === 'runtime_unsupported' ? (
              <p className="empty-copy">{degradedCopy(stepsCard)}</p>
            ) : stepsTrendQuery.isLoading ? (
              <p className="product-meta">Loading…</p>
            ) : stepsTrendQuery.isError ? (
              <p className="error">{LOAD_ERROR_COPY}</p>
            ) : stepsSparkPoints.length > 0 ? (
              <Sparkline label="7-day steps trend" points={stepsSparkPoints} tone="health" />
            ) : (
              <p className="empty-copy">No steps recorded in the last 7 days.</p>
            )}
          </div>
          <div>
            <p className="card-eyebrow">7-day resting HR</p>
            {!rhrAllowed ? (
              <p className="empty-copy">{degradedCopy(rhrCard)}</p>
            ) : rhrTrendQuery.isLoading ? (
              <p className="product-meta">Loading…</p>
            ) : rhrTrendQuery.isError ? (
              <p className="error">{LOAD_ERROR_COPY}</p>
            ) : rhrSparkPoints.length > 0 ? (
              <Sparkline
                label="7-day resting heart rate trend"
                points={rhrSparkPoints}
                tone="activity"
              />
            ) : (
              <p className="empty-copy">No resting HR readings in the last 7 days.</p>
            )}
          </div>
        </div>
      </DashboardCard>

      {/* 5. Sleep & Heart rate detail cards */}
      <HealthCard
        title="Sleep"
        state={sleepCard}
        emptyText="No sleep recorded for last night."
        onRetry={() => void sleepQuery.refetch()}
      >
        {sleepStages && (
          <div style={{ margin: '0.5rem 0' }}>
            <SleepStagesBar label="Last night sleep stages" stages={sleepStages} compact />
          </div>
        )}
        <Link to="/health/sleep">Sleep detail</Link>
      </HealthCard>

      <HealthCard
        title="Heart rate"
        state={heartCard}
        emptyText="No heart rate recorded yet."
        onRetry={() => void vitalsQuery.refetch()}
      >
        <Link to="/health/vitals">Vitals</Link>
      </HealthCard>

      <p className="product-meta">
        <Link to="/health/sleep">Sleep detail</Link> · <Link to="/health/vitals">Vitals</Link> ·{' '}
        <Link to="/health/trends">Trends</Link> ·{' '}
        <Link to="/settings/health">Health Connect and sync settings</Link>
      </p>
    </main>
  )
}
