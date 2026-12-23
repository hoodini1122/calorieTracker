import { Link } from 'react-router-dom'
import type { DaySummary, UserProfile, WeightLog, WellnessSummary } from '../api/client'
import trainingHeroImg from '../assets/training/training-hero.png'
import { formatLocalDate } from '../diary/formatDay'
import { buildMicronutrientRows } from '../diary/nutritionDashboard'
import { ThemeToggleButton } from '../theme/theme'
import { DashboardCard } from '../ui/Card'
import { IconDroplet, IconHeart, IconLeaf, IconMoon, IconScale } from '../ui/Icons'
import {
  MacroMiniRing,
  SleepStagesBar,
  Sparkline,
  type SleepStageSegment,
} from '../ui/MiniCharts'
import { HeaderDatePill } from '../ui/v5'
import {
  IconChevronRight,
  IconFlame,
  IconFootprints,
  IconHeartPulse,
  IconMoonOutline,
} from '../ui/v5/v5Icons'
import {
  formatDuration,
  formatInt,
  formatOneDecimal,
  sleepQualityLabel,
} from '../wellness/formatWellness'
import type { QuickLogAction } from '../wellness/QuickLogSheet'

export interface FeaturedTrainingBanner {
  planName: string
  workoutName: string
  exerciseCount: number
  estimatedMin: number
  to: string
}

type Props = {
  me: Pick<UserProfile, 'displayName' | 'avatarUrl'> | null
  summary: DaySummary
  weightHistory: WeightLog[]
  wellness?: WellnessSummary | null
  stepsTrend?: number[]
  healthStepsToday?: number | null
  healthActiveKcalToday?: number | null
  latestHrBpm?: number | null
  restingHrBpm?: number | null
  hrvMs?: number | null
  sleepStages?: SleepStageSegment[] | null
  healthSleepDurationMin?: number | null
  featuredTraining?: FeaturedTrainingBanner | null
  selectedDate: string
  onSelectDate: (isoDate: string) => void
  onOpenQuickLog?: (action: QuickLogAction) => void
}

const MACRO_ROWS = [
  { code: 'protein', label: 'Protein', tone: 'protein' },
  { code: 'carbohydrates', label: 'Carbs', tone: 'carbs' },
  { code: 'fat', label: 'Fat', tone: 'fat' },
] as const

const RING_RADIUS = 49
const RING_CIRC = 2 * Math.PI * RING_RADIUS

function formatDurationSpaced(minutes: number): string {
  const h = Math.floor(minutes / 60)
  const m = Math.round(minutes % 60)
  return `${h} h ${m} min`
}

export default function DashboardView({
  summary,
  weightHistory,
  wellness = null,
  stepsTrend = [],
  healthStepsToday = null,
  healthActiveKcalToday = null,
  latestHrBpm = null,
  restingHrBpm = null,
  hrvMs = null,
  sleepStages = null,
  healthSleepDurationMin = null,
  featuredTraining = null,
  selectedDate,
  onSelectDate,
  onOpenQuickLog,
}: Props) {
  const today = formatLocalDate()

  const energy = summary.totals.find((item) => item.code === 'energy_kcal')
  const eatenKcal = energy?.amount ?? 0
  const goalKcal = energy?.target ?? null
  const remaining = goalKcal != null ? Math.max(0, goalKcal - eatenKcal) : null
  const caloriePercent = goalKcal ? Math.min(100, Math.round((eatenKcal / goalKcal) * 100)) : 0
  const ringOffset = RING_CIRC * (1 - caloriePercent / 100)

  const sortedWeights = [...weightHistory].sort(
    (a, b) => new Date(a.measuredAt).getTime() - new Date(b.measuredAt).getTime(),
  )
  const latestWeight = sortedWeights.at(-1) ?? null
  const firstWeight = sortedWeights.at(0) ?? null
  const weightDelta =
    latestWeight && firstWeight && sortedWeights.length > 1
      ? latestWeight.weightKg - firstWeight.weightKg
      : null
  const weightPoints = sortedWeights.map((entry) => entry.weightKg)

  const stepsTarget = wellness?.targets.steps ?? 10000
  const activeKcalTarget =
    (wellness?.targets as { activeKcal?: number } | undefined)?.activeKcal ?? 600
  const sleepTargetMin = wellness?.targets.sleepMin ?? 480

  const activity = wellness?.activity ?? null
  const sleep = wellness?.sleep ?? null
  const stepsToday = activity?.steps ?? healthStepsToday ?? null
  const activeKcal = healthActiveKcalToday ?? null
  const sleepDurationMin = sleep?.durationMin ?? healthSleepDurationMin ?? null
  const displayHrBpm = latestHrBpm ?? restingHrBpm ?? null

  const stepsPercent =
    stepsToday != null && stepsTarget > 0
      ? Math.min(100, Math.round((stepsToday / stepsTarget) * 100))
      : 0
  const activeKcalPercent =
    activeKcal != null && activeKcalTarget > 0
      ? Math.min(100, Math.round((activeKcal / activeKcalTarget) * 100))
      : 0
  const waterAmount = summary.water.amountMl
  const waterTarget = summary.water.targetMl ?? 2500
  const waterPercent =
    waterTarget > 0 ? Math.min(100, Math.round((waterAmount / waterTarget) * 100)) : 0

  const microHighlights = pickMicroHighlights(summary.totals)
  const diaryPath = `/diary?date=${encodeURIComponent(selectedDate)}`
  const healthPath = `/health?date=${encodeURIComponent(selectedDate)}`

  return (
    <main className="v5-today-page v5-domain-today">
      <div className="v5-today-fold">
        <header className="v5-today-header">
          <h1 className="v5-root-title">Today</h1>
          <div className="v5-root-header-right">
            <ThemeToggleButton />
            <HeaderDatePill date={selectedDate} maxDate={today} onChange={onSelectDate} />
          </div>
        </header>

        {/* 1. Nutrition hero summary card */}
        <section className="v5-today-nutrition-card" aria-label="Nutrition">
          <div className="v5-today-nutrition-top">
            <div
              className="v5-today-ring-wrap"
              role="img"
              aria-label={remaining != null ? `Calories left: ${formatInt(remaining)}` : `Calories logged: ${formatInt(eatenKcal)}`}
            >
              <svg className="v5-today-ring-svg" viewBox="0 0 112 112" aria-hidden="true">
                <circle className="v5-today-ring-track" cx="56" cy="56" r={RING_RADIUS} />
                <circle
                  className="v5-today-ring-fill"
                  cx="56"
                  cy="56"
                  r={RING_RADIUS}
                  strokeDasharray={RING_CIRC}
                  strokeDashoffset={ringOffset}
                />
              </svg>
              <div className="v5-today-ring-center">
                <strong>{remaining != null ? formatInt(remaining) : formatInt(eatenKcal)}</strong>
                <span>{remaining != null ? 'kcal left' : 'kcal'}</span>
              </div>
            </div>

            <div className="v5-today-nutrition-stats">
              <Link to={diaryPath} className="v5-today-nutrition-head">
                <h2>Nutrition</h2>
                <IconChevronRight />
              </Link>
              <div className="v5-today-stat-line">
                <span>Eaten</span>
                <strong>{formatInt(eatenKcal)} kcal</strong>
              </div>
              <div className="v5-today-stat-line">
                <span>Daily goal</span>
                <strong>{goalKcal != null ? `${formatInt(goalKcal)} kcal` : '—'}</strong>
              </div>
            </div>
          </div>

          <div className="v5-today-macros" aria-label="Macros">
            {MACRO_ROWS.map((macro) => {
              const total = summary.totals.find((item) => item.code === macro.code)
              const amount = total?.amount ?? 0
              const target = total?.target ?? null
              const percent = target ? Math.min(100, Math.round((amount / target) * 100)) : 0
              return (
                <div key={macro.code} className="v5-today-macro">
                  <span className="v5-today-macro-label">
                    <span className={`v5-macro-dot v5-macro-dot--${macro.tone}`} aria-hidden="true" />
                    {macro.label}
                  </span>
                  <span className="v5-today-macro-value">
                    <strong>{formatInt(amount)} g</strong>
                    {target != null ? ` / ${formatInt(target)} g` : ''}
                  </span>
                  <div
                    className="v5-today-macro-track"
                    role="progressbar"
                    aria-label={`${macro.label} target progress`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={percent}
                  >
                    <div
                      className={`v5-today-macro-fill v5-today-macro-fill--${macro.tone}`}
                      style={{ width: `${percent}%` }}
                    />
                  </div>
                </div>
              )
            })}
          </div>
        </section>

        {/* 2. Training banner */}
        <section aria-labelledby="today-training-heading">
          <div className="v5-today-section-head">
            <h2 id="today-training-heading">Training</h2>
            <Link to="/training" className="v5-today-section-link">
              View plan
              <IconChevronRight />
            </Link>
          </div>
          <Link
            to={featuredTraining?.to ?? '/training'}
            className="v5-today-training-banner"
            style={{ backgroundImage: `url(${trainingHeroImg})` }}
          >
            <span className="v5-today-training-eyebrow">
              {featuredTraining?.planName ?? 'Training'}
            </span>
            <h3 className="v5-today-training-title">
              {featuredTraining?.workoutName ?? 'Start a workout'}
            </h3>
            <p className="v5-today-training-meta">
              {featuredTraining
                ? `${featuredTraining.exerciseCount} exercises · ${featuredTraining.estimatedMin} min`
                : 'Open your training plan'}
            </p>
          </Link>
        </section>

        {/* 3. Activity & vitals */}
        <section aria-labelledby="today-activity-heading">
          <div className="v5-today-section-head">
            <h2 id="today-activity-heading">Activity &amp; vitals</h2>
            <Link to={healthPath} className="v5-today-section-link">
              Health Connect
              <IconChevronRight />
            </Link>
          </div>

          <div className="v5-today-activity-grid">
            <Link to={healthPath} className="v5-today-activity-card">
              <span className="v5-today-activity-head v5-today-activity-head--active">
                <IconFlame />
                Active calories
              </span>
              <div className="v5-today-activity-value">
                {activeKcal != null ? (
                  <>
                    {formatInt(activeKcal)}
                    <small>kcal</small>
                  </>
                ) : (
                  '—'
                )}
              </div>
              <div
                className="v5-today-activity-bar"
                role="progressbar"
                aria-label="Active calories"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={activeKcalPercent}
              >
                <div
                  className="v5-today-activity-fill v5-today-activity-fill--active"
                  style={{ width: `${activeKcalPercent}%` }}
                />
              </div>
              <span className="v5-today-activity-caption">
                {activeKcal != null ? `of ${formatInt(activeKcalTarget)} kcal` : 'Not available'}
              </span>
            </Link>

            <Link to={healthPath} className="v5-today-activity-card">
              <span className="v5-today-activity-head v5-today-activity-head--steps">
                <IconFootprints />
                Steps
              </span>
              <div className="v5-today-activity-value">
                {stepsToday != null ? formatInt(stepsToday) : '—'}
              </div>
              <div
                className="v5-today-activity-bar"
                role="progressbar"
                aria-label="Steps goal"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={stepsPercent}
              >
                <div
                  className="v5-today-activity-fill v5-today-activity-fill--steps"
                  style={{ width: `${stepsPercent}%` }}
                />
              </div>
              <span className="v5-today-activity-caption">
                {stepsToday != null ? `of ${formatInt(stepsTarget)} steps` : 'No steps yet'}
              </span>
            </Link>
          </div>

          <Link to={healthPath} className="v5-today-vitals-footer">
            <div className="v5-today-vitals-items">
              <span className="v5-today-vital-chip v5-today-vital-chip--hr">
                <IconHeartPulse />
                {displayHrBpm != null ? `${formatOneDecimal(displayHrBpm)} bpm` : '—'}
              </span>
              <span className="v5-today-vital-sep" aria-hidden="true" />
              <span className="v5-today-vital-chip v5-today-vital-chip--sleep">
                <IconMoonOutline />
                {sleepDurationMin != null ? formatDurationSpaced(sleepDurationMin) : '—'}
              </span>
            </div>
            <IconChevronRight />
          </Link>
        </section>
      </div>

      {/* Below the initial 400x872 fold: Hydration, Weight, Sleep, At a glance */}
      <div className="v5-today-secondary">
        <DashboardCard
          density="insight"
          icon={
            <span className="card-icon card-icon-health" aria-hidden="true">
              <IconHeart />
            </span>
          }
          title="Hydration & Weight"
          eyebrow="Daily log"
          action={
            <Link className="card-action card-action-health" to={healthPath}>
              Details
            </Link>
          }
        >
          <div className="mid-tile-grid" aria-label="Hydration and weight">
            <div className="mid-tile mid-tile-hydration">
              <div className="mid-tile-head">
                <span className="mid-tile-icon" aria-hidden="true">
                  <IconDroplet />
                </span>
                <span className="mid-tile-label">Water</span>
              </div>
              <strong className="mid-tile-value">{formatInt(waterAmount)} ml</strong>
              <div
                className="mid-mini-track"
                role="progressbar"
                aria-label="Water intake"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={waterPercent}
              >
                <div className="mid-mini-fill" style={{ width: `${waterPercent}%` }} />
              </div>
            </div>

            <div className="mid-tile mid-tile-neutral">
              <div className="mid-tile-head">
                <span className="mid-tile-icon" aria-hidden="true">
                  <IconScale />
                </span>
                <span className="mid-tile-label">Weight</span>
              </div>
              <strong className="mid-tile-value">
                {latestWeight ? `${latestWeight.weightKg.toFixed(1)} kg` : '—'}
              </strong>
              <span className="mid-tile-sub">
                {latestWeight ? 'Latest check-in' : 'Not logged'}
              </span>
            </div>
          </div>
          {stepsToday == null && (
            <div className="wellness-empty-inline" style={{ marginTop: 12 }}>
              <div>
                <p className="wellness-empty-title">No steps yet</p>
                <p className="wellness-empty-copy">Log your first walk to track daily movement.</p>
              </div>
              {onOpenQuickLog ? (
                <button
                  type="button"
                  className="btn btn-secondary btn-compact"
                  onClick={() => onOpenQuickLog('steps')}
                >
                  Log steps
                </button>
              ) : (
                <Link to={healthPath} className="btn btn-secondary btn-compact">
                  Log steps
                </Link>
              )}
            </div>
          )}
          {stepsTrend.length > 0 && (
            <div className="mid-steps-spark" style={{ marginTop: 10 }}>
              <Sparkline label="7-day steps trend" points={stepsTrend} tone="health" />
              <span className="mid-spark-caption">7d steps</span>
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
          title="Sleep"
          eyebrow="Last night"
          action={
            <Link className="card-action card-action-sleep" to={`/health/sleep?date=${selectedDate}`}>
              Details
            </Link>
          }
        >
          {sleepDurationMin != null ? (
            <>
              <div className="mid-sleep-hero">
                <div>
                  <p className="summary-domain-value">{formatDuration(sleepDurationMin)}</p>
                  <p className="summary-domain-sub">
                    Goal {formatDuration(sleepTargetMin)}
                    {sleep ? ` · ${sleep.qualityLabel || sleepQualityLabel(sleep.qualityScore)}` : ''}
                  </p>
                </div>
                <MacroMiniRing
                  label="Goal"
                  value={`${Math.min(100, Math.round((sleepDurationMin / sleepTargetMin) * 100))}%`}
                  percent={Math.min(100, Math.round((sleepDurationMin / sleepTargetMin) * 100))}
                  tone="sleep"
                />
              </div>
              <div className="mid-sleep-stages-wrap">
                {sleepStages ? (
                  <SleepStagesBar label="Last night sleep stages" stages={sleepStages} compact />
                ) : (
                  <p className="mid-tile-sub">No sleep stage data recorded.</p>
                )}
              </div>
            </>
          ) : (
            <div className="wellness-empty-inline">
              <div>
                <p className="wellness-empty-title">Log last night&apos;s sleep</p>
                <p className="wellness-empty-copy">
                  Track bedtime, wake time, and recovery quality.
                </p>
              </div>
              {onOpenQuickLog ? (
                <button
                  type="button"
                  className="btn btn-secondary btn-compact"
                  onClick={() => onOpenQuickLog('sleep')}
                >
                  Log sleep
                </button>
              ) : (
                <Link to="/health/sleep" className="btn btn-secondary btn-compact">
                  Log sleep
                </Link>
              )}
            </div>
          )}
        </DashboardCard>

        <DashboardCard
          density="insight"
          icon={<IconLeaf />}
          title="At a glance"
          eyebrow="Insights"
          action={
            <Link className="card-action" to="/nutrition/nutrients">
              Details
            </Link>
          }
        >
          <div className="mid-insights-grid" aria-label="At a glance insights">
            <div className="mid-insight-box">
              <div className="mid-insight-head">
                <span className="mid-tile-label">Weight · 30d</span>
                {weightDelta != null && (
                  <strong className="mid-insight-delta">
                    {weightDelta > 0 ? '+' : ''}
                    {weightDelta.toFixed(1)} kg
                  </strong>
                )}
              </div>
              <p className="mid-insight-value">
                {latestWeight ? `${latestWeight.weightKg.toFixed(1)} kg` : '—'}
              </p>
              {weightPoints.length > 0 ? (
                <div className="mid-insight-spark">
                  <Sparkline label="30-day weight sparkline" points={weightPoints} />
                </div>
              ) : (
                <p className="mid-tile-sub">No weigh-ins yet</p>
              )}
            </div>

            <div className="mid-insight-box">
              <span className="mid-tile-label">Micronutrients</span>
              {microHighlights.length > 0 ? (
                <ul className="mid-micro-highlights" aria-label="Micronutrient highlights">
                  {microHighlights.map((item) => (
                    <li key={item.code} className="mid-micro-row">
                      <div className="mid-micro-head">
                        <span className="mid-micro-name">{item.label}</span>
                        <span className="mid-micro-status">
                          {item.percent}% · {item.percent >= 100 ? 'Met' : 'Low'}
                        </span>
                      </div>
                      <div
                        className={`mid-mini-track mid-micro-track-${item.percent >= 100 ? 'met' : 'low'}`}
                        role="progressbar"
                        aria-label={`${item.label}: ${item.percent}%`}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={Math.min(100, item.percent)}
                      >
                        <div
                          className="mid-mini-fill"
                          style={{ width: `${Math.min(100, item.percent)}%` }}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mid-tile-sub">
                  {hrvMs != null
                    ? `HRV ${formatOneDecimal(hrvMs)} ms`
                    : 'Log meals to see vitamin and mineral highlights.'}
                </p>
              )}
            </div>
          </div>
        </DashboardCard>
      </div>
    </main>
  )
}

function pickMicroHighlights(totals: DaySummary['totals']) {
  const all = [
    ...buildMicronutrientRows(totals, 'vitamin'),
    ...buildMicronutrientRows(totals, 'mineral'),
  ].filter((row) => row.percent > 0)
  if (all.length === 0) return []
  const sorted = [...all].sort((a, b) => a.percent - b.percent)
  const lowestTwo = sorted.slice(0, 2)
  const highest = sorted[sorted.length - 1]
  return highest && !lowestTwo.some((row) => row.code === highest.code)
    ? [...lowestTwo, highest]
    : sorted.slice(0, 3)
}
