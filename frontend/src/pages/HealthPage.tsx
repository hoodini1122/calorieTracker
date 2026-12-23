import { useEffect } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import {
  fetchHealthDaily,
  fetchHealthSyncStatus,
  fetchLatestVitals,
  fetchMe,
  fetchMood,
  fetchSleep,
  fetchSleepNights,
  fetchStress,
  fetchVitals,
  fetchVitalsOverview,
  fetchWater,
  fetchWeightHistory,
  fetchWellnessSummary,
  type HealthSleepSession,
  type V5VitalMetricId,
} from '../api/client'
import sleepDaySvg from '../assets/sleep/day.svg'
import sleepDarkSvg from '../assets/sleep/dark.svg'
import { formatLocalTimestamp } from '../health/formatLocalTime'
import { formatLocalClock, formatVitalValue, VITAL_META, VITAL_ORDER } from '../health/sleepChart'
import { formatSecondsHm } from '../health/sleepStats'
import { buildOriginState, useRestoreScroll } from '../navigation/origin'
import { ThemeToggleButton, useTheme } from '../theme/theme'
import {
  HeaderDatePill,
  IconActivity,
  IconChevronRight,
  IconDroplets,
  IconFlame,
  IconFootprints as V5IconFootprints,
  IconHeartFilled,
  IconMoonOutline,
  IconRefreshCw,
  IconThermometer,
  IconWind,
  IconZap,
  ProgressBar,
  VitalTileRow,
  type VitalTileItem,
} from '../ui/v5'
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

function healthVitalIcon(id: V5VitalMetricId) {
  switch (id) {
    case 'HEART_RATE':
      return <IconHeartFilled />
    case 'OXYGEN_SATURATION':
      return <IconDroplets />
    case 'HRV_RMSSD':
      return <IconActivity />
    case 'RESPIRATORY_RATE':
      return <IconWind />
    case 'BODY_TEMPERATURE':
      return <IconThermometer />
  }
}

function MiniAwakeStressBars({ scores }: { scores: number[] }) {
  const sampled = scores.length > 24
    ? Array.from({ length: 24 }, (_, i) => scores[Math.round((i / 23) * (scores.length - 1))])
    : scores
  const W = 132
  const H = 38
  const gap = 2
  const barW = Math.max(2, (W - gap * (sampled.length - 1)) / Math.max(1, sampled.length))
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
      {sampled.map((v, i) => {
        const bh = Math.max(4, (Math.min(100, Math.max(8, v)) / 100) * H)
        const fill =
          v <= 33
            ? 'var(--v5-stress-low)'
            : v <= 66
              ? 'var(--v5-stress-moderate)'
              : 'var(--v5-stress-high)'
        return (
          <rect
            key={i}
            x={i * (barW + gap)}
            y={H - bh}
            width={barW}
            height={bh}
            rx={1.5}
            fill={fill}
          />
        )
      })}
    </svg>
  )
}

export default function HealthPage() {
  const location = useLocation()
  const navigate = useNavigate()
  const { theme } = useTheme()
  const [searchParams, setSearchParams] = useSearchParams()
  const restoreState = (location.state ?? null) as { restoreDate?: string; restoreScrollY?: number } | null
  const access = useHealthAccess()
  const today = formatLocalDate()
  const selectedDate = searchParams.get('date') || restoreState?.restoreDate || today
  const yesterday = shiftLocalDate(selectedDate, -1)
  const weekFrom = shiftLocalDate(selectedDate, -6)
  const weekDays = buildWeekStrip(selectedDate, (iso) => formatDiaryDayLabel(iso, today))

  function setSelectedDate(nextDate: string) {
    const next = new URLSearchParams(searchParams)
    next.set('date', nextDate)
    setSearchParams(next, { replace: true })
  }

  useEffect(() => {
    if (restoreState?.restoreDate && searchParams.get('date') !== restoreState.restoreDate) {
      setSelectedDate(restoreState.restoreDate)
    }
    if (typeof restoreState?.restoreScrollY === 'number' && typeof window.scrollTo === 'function') {
      window.scrollTo(0, restoreState.restoreScrollY)
    }
  }, [restoreState?.restoreDate, restoreState?.restoreScrollY])

  const stepsAllowed = typeAccessState(access.data, 'STEPS') === null
  const sleepAllowed = typeAccessState(access.data, 'SLEEP_SESSION') === null
  const heartAllowed = typeAccessState(access.data, 'HEART_RATE') === null
  const rhrAllowed = typeAccessState(access.data, 'RESTING_HEART_RATE') === null
  const hrvAllowed = typeAccessState(access.data, 'HRV_RMSSD') === null

  useRestoreScroll('/health', restoreState?.restoreScrollY)

  // v5 summary queries (isolated so a missing or failed source never blocks other cards).
  const syncStatusQuery = useQuery({
    queryKey: ['health', 'sync-status'],
    queryFn: () => fetchHealthSyncStatus(),
    retry: false,
  })
  const v5NightQuery = useQuery({
    queryKey: ['health', 'v5', 'sleep-night', selectedDate],
    queryFn: () => fetchSleepNights({ from: selectedDate, to: selectedDate }),
    retry: false,
  })
  const v5StressQuery = useQuery({
    queryKey: ['health', 'v5', 'stress', selectedDate],
    queryFn: () => fetchStress({ date: selectedDate }),
    retry: false,
  })
  const v5OverviewQuery = useQuery({
    queryKey: ['health', 'v5', 'vitals-overview', selectedDate],
    queryFn: () => fetchVitalsOverview({ date: selectedDate, days: 7 }),
    retry: false,
  })

  // Primary daily Health Connect reads (declared first so each card's failure is isolated).
  const stepsQuery = useQuery({
    queryKey: ['health', 'daily', selectedDate],
    queryFn: () => fetchHealthDaily({ from: selectedDate, to: selectedDate, metrics: ['STEPS'] }),
    enabled: stepsAllowed,
  })
  const activeEnergyQuery = useQuery({
    queryKey: ['health', 'daily', 'active-kcal', selectedDate],
    queryFn: () => fetchHealthDaily({ from: selectedDate, to: selectedDate, metrics: ['ACTIVE_CALORIES'] }),
    enabled: typeAccessState(access.data, 'ACTIVE_CALORIES') === null && stepsQuery.isFetched,
    retry: false,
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

  const latestSyncRow = (syncStatusQuery.data ?? [])
    .slice()
    .sort((a, b) => Date.parse(b.lastBatchAt) - Date.parse(a.lastBatchAt))[0] ?? null
  const syncClockLabel = latestSyncRow?.lastBatchAt
    ? `Synced at ${formatLocalClock(latestSyncRow.lastBatchAt)}`
    : null
  const syncLabel = latestSyncRow?.lastBatchAt
    ? `Synced ${formatLocalTimestamp(latestSyncRow.lastBatchAt, today)}`
    : null
  const activeEnergyDay =
    activeEnergyQuery.data?.days.find((d) => d.date === selectedDate)?.metrics.ACTIVE_CALORIES ?? null
  const totalEnergyDay =
    activeEnergyQuery.data?.days.find((d) => d.date === selectedDate)?.metrics.TOTAL_CALORIES ?? null
  const activeGoalKcal =
    (wellnessQuery.data?.targets as { activeKcal?: number } | undefined)?.activeKcal ?? null
  const awakeStress = v5StressQuery.data?.awake ?? null
  const awakeStressBars = awakeStress?.slots?.map((s) => s.score) ?? []
  const v5Night = v5NightQuery.data?.find((d) => d.wakeDate === selectedDate)?.night ?? null
  const v5MetricsMap = new Map(
    (v5OverviewQuery.data?.metrics ?? []).map((m) => [m.metric, m]),
  )
  const sleepTargetMin = wellnessQuery.data?.targets.sleepMin ?? null
  const originState = buildOriginState('/health', {
    originDate: selectedDate,
  })
  const showV5Strip = Boolean(
    v5StressQuery.data ||
      v5StressQuery.isError ||
      v5OverviewQuery.data ||
      v5OverviewQuery.isError ||
      v5NightQuery.data ||
      v5NightQuery.isError ||
      activeEnergyDay != null,
  )
  const heroBg = theme === 'dark' ? sleepDarkSvg : sleepDaySvg
  const heroSkyClass = theme === 'dark' ? 'v5-health-sleep-hero--dark' : 'v5-health-sleep-hero--day'
  const nightAsleepMins = v5Night ? Math.max(0, Math.round(v5Night.asleepSec / 60)) : null
  const nightH = nightAsleepMins != null ? Math.floor(nightAsleepMins / 60) : null
  const nightM = nightAsleepMins != null ? nightAsleepMins % 60 : null

  const healthVitalTiles: VitalTileItem<V5VitalMetricId>[] = VITAL_ORDER.map((id) => {
    const meta = VITAL_META[id]
    const reading = v5MetricsMap.get(id)?.latest ?? null
    return {
      key: id,
      label: meta.tileLabel,
      value: formatVitalValue(id, reading?.v),
      unit: id === 'RESPIRATORY_RATE' ? 'brpm' : meta.shortUnit,
      icon: healthVitalIcon(id),
      color: meta.vitalVar,
      iconColor: meta.vitalVar,
      unavailable: reading?.v == null,
      ariaLabel: `${meta.tileLabel}: ${formatVitalValue(id, reading?.v)} ${meta.shortUnit}`,
    }
  })

  return (
    <main className="v5-page v5-domain-health health-page">
      <PendingResetNotice />

      <header className="v5-health-root-header screen-header">
        <div>
          <h1 className="v5-root-title">Health</h1>
          <p className="sr-only">
            {formatDiaryDayLabel(selectedDate, today)}
            {syncLabel ? ` · ${syncLabel}` : ''}
          </p>
        </div>
        <div className="v5-health-root-header-right">
          <ThemeToggleButton />
          <HeaderDatePill date={selectedDate} maxDate={today} onChange={setSelectedDate} />
        </div>
      </header>

      {syncClockLabel && (
        <div className="v5-sync-row">
          <span className="v5-sync-row-left">
            <IconRefreshCw />
            Health Connect
          </span>
          <span>{syncClockLabel}</span>
        </div>
      )}

      {/* v5 Health summary strip: stacked Sleep, Stress, Latest Vitals (110px), Activity triple */}
      {showV5Strip && (
        <section className="v5-health-summary-strip" aria-label="Health summary overview">
          <div data-testid="health-sleep-summary-link">
            <Link
              to={`/health/sleep?date=${selectedDate}`}
              state={originState}
              className={`v5-health-sleep-hero ${heroSkyClass}`}
              style={{ backgroundImage: `url(${heroBg})` }}
            >
              <div className="v5-health-sleep-hero-top">
                <span className="v5-health-sleep-title-row">
                  <IconMoonOutline />
                  Sleep
                </span>
                <IconChevronRight className="v5-header-date-cal" />
              </div>
              <div>
                <p className="v5-sleep-hero-duration">
                  {v5NightQuery.isError ? (
                    'Error'
                  ) : v5Night && nightH != null && nightM != null ? (
                    <>
                      <span className="sr-only">{formatSecondsHm(v5Night.asleepSec)}</span>
                      <span aria-hidden="true">
                        {nightH}
                        <span className="v5-sleep-hero-unit">h</span>
                        {nightM}
                        <span className="v5-sleep-hero-unit">min</span>
                      </span>
                    </>
                  ) : (
                    '—'
                  )}
                </p>
                <p className="v5-sleep-hero-target">
                  {v5NightQuery.isError
                    ? 'Could not load'
                    : sleepTargetMin
                      ? `Last night · ${sleepTargetMin % 60 === 0 ? `${sleepTargetMin / 60} h` : `${sleepTargetMin} min`} goal`
                      : 'Last night'}
                </p>
              </div>
            </Link>
            {v5NightQuery.isError && (
              <button
                type="button"
                className="btn btn-secondary btn-compact"
                style={{ marginTop: '6px' }}
                onClick={() => void v5NightQuery.refetch()}
              >
                Try again
              </button>
            )}
          </div>

          <div data-testid="health-stress-card">
            <Link
              to={`/health/stress?mode=awake&date=${selectedDate}`}
              state={originState}
              className="v5-health-stress-card"
            >
              <div className="v5-health-stress-head">
                <span className="v5-health-sleep-title-row">
                  <span style={{ color: 'var(--v5-training-action)', display: 'inline-flex' }}>
                    <IconActivity />
                  </span>
                  Stress
                </span>
                <IconChevronRight className="v5-header-date-cal" />
              </div>
              <div className="v5-health-stress-body">
                <div>
                  <p className="v5-health-stress-score">
                    {v5StressQuery.isError
                      ? 'Error'
                      : awakeStress?.status === 'OK' && awakeStress.latest
                        ? awakeStress.latest.score
                        : '—'}
                    {awakeStress?.status === 'OK' && awakeStress.latest && <span>/ 100</span>}
                  </p>
                  <span className="v5-metric-card-sub">
                    {v5StressQuery.isError
                      ? 'Could not load'
                      : awakeStress?.status === 'OK' && awakeStress.latest
                        ? `Latest estimate · ${formatLocalClock(awakeStress.latest.t)}`
                        : awakeStress
                          ? 'Unavailable'
                          : 'Loading…'}
                  </span>
                </div>
                {awakeStressBars.length > 0 && <MiniAwakeStressBars scores={awakeStressBars} />}
              </div>
            </Link>
            {v5StressQuery.isError && (
              <button
                type="button"
                className="btn btn-secondary btn-compact"
                style={{ marginTop: '6px' }}
                onClick={() => void v5StressQuery.refetch()}
              >
                Try again
              </button>
            )}
          </div>

          {v5OverviewQuery.isError && (
            <div className="v5-card" role="alert">
              <p className="error">Could not load latest vitals.</p>
              <button
                type="button"
                className="btn btn-secondary btn-compact"
                onClick={() => void v5OverviewQuery.refetch()}
              >
                Try again
              </button>
            </div>
          )}

          {v5OverviewQuery.data && (
            <div>
              <div className="v5-sleep-section-head" style={{ marginTop: '4px' }}>
                <h2 className="v5-sleep-section-title">Latest vitals</h2>
                <Link
                  to={`/health/vitals/overview?mode=latest&date=${selectedDate}`}
                  state={originState}
                  className="v5-sleep-link-inline"
                  style={{ color: 'var(--v5-secondary)' }}
                >
                  View all
                  <IconChevronRight />
                </Link>
              </div>
              <div data-testid="health-latest-vitals-row">
                <VitalTileRow
                  items={healthVitalTiles}
                  tileHeight={110}
                  ariaLabel="Latest vitals"
                  onSelect={(id) =>
                    navigate(`/health/vitals/${VITAL_META[id].slug}?date=${selectedDate}`, {
                      state: originState,
                    })
                  }
                />
              </div>
            </div>
          )}

          <div className="v5-card" data-testid="health-activity-triple">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
              <h2 className="v5-sleep-section-title">Activity</h2>
              <span className="v5-metric-card-sub">
                {selectedDate === today ? 'Today' : formatDiaryDayLabel(selectedDate, today)}
              </span>
            </div>
            <div className="v5-activity-triple">
              <div className="v5-activity-stat">
                <span className="v5-activity-stat-head">
                  <span style={{ color: 'var(--v5-nutrition-action)', display: 'inline-flex' }}>
                    <V5IconFootprints />
                  </span>
                  Steps
                </span>
                <strong>{stepsValue != null ? formatInt(stepsValue) : '—'}</strong>
                <ProgressBar
                  label="Steps progress"
                  value={stepsValue ?? 0}
                  max={stepsTarget}
                  color="var(--v5-nutrition-protein)"
                  height={6}
                />
                <small>of {formatInt(stepsTarget)} steps</small>
              </div>
              <div className="v5-activity-stat">
                <span className="v5-activity-stat-head">
                  <span style={{ color: 'var(--v5-training-action)', display: 'inline-flex' }}>
                    <IconFlame />
                  </span>
                  Active
                </span>
                <strong>
                  {activeEnergyDay?.sum != null ? (
                    <>
                      {Math.round(activeEnergyDay.sum)}
                      <span className="v5-sleep-stat-unit">kcal</span>
                    </>
                  ) : (
                    '—'
                  )}
                </strong>
                {activeGoalKcal != null && activeGoalKcal > 0 ? (
                  <>
                    <ProgressBar
                      label="Active energy progress"
                      value={activeEnergyDay?.sum ?? 0}
                      max={activeGoalKcal}
                      color="var(--v5-training-action)"
                      height={6}
                    />
                    <small>of {formatInt(activeGoalKcal)} kcal</small>
                  </>
                ) : (
                  <small>Active energy</small>
                )}
              </div>
              <div className="v5-activity-stat">
                <span className="v5-activity-stat-head">
                  <span style={{ color: 'var(--v5-stress-moderate)', display: 'inline-flex' }}>
                    <IconZap />
                  </span>
                  Total burned
                </span>
                {totalEnergyDay?.sum != null ? (
                  <strong>
                    {formatInt(Math.round(totalEnergyDay.sum))}
                    <span className="v5-sleep-stat-unit">kcal</span>
                  </strong>
                ) : (
                  <strong style={{ fontSize: '12px', color: 'var(--v5-secondary)' }}>Not available</strong>
                )}
                <small>Active + rest</small>
              </div>
            </div>
          </div>
        </section>
      )}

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
