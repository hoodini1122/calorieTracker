import { Link } from 'react-router-dom'
import type { DaySummary, UserProfile, WeightLog, WellnessSummary } from '../api/client'
import { formatDiaryDayLabel, formatLocalDate } from '../diary/formatDay'
import { buildMicronutrientRows } from '../diary/nutritionDashboard'
import { DashboardCard } from '../ui/Card'
import {
  IconBolt,
  IconDroplet,
  IconHeart,
  IconLeaf,
  IconMoon,
  IconScale,
} from '../ui/Icons'
import {
  MacroMiniRing,
  ProgressRing,
  SleepStagesBar,
  Sparkline,
  type SleepStageSegment,
} from '../ui/MiniCharts'
import {
  buildWeekStrip,
  formatDuration,
  formatInt,
  formatOneDecimal,
  sleepQualityLabel,
} from '../wellness/formatWellness'
import type { QuickLogAction } from '../wellness/QuickLogSheet'

type Props = {
  me: Pick<UserProfile, 'displayName' | 'avatarUrl'> | null
  summary: DaySummary
  weightHistory: WeightLog[]
  wellness?: WellnessSummary | null
  stepsTrend?: number[]
  healthStepsToday?: number | null
  restingHrBpm?: number | null
  hrvMs?: number | null
  sleepStages?: SleepStageSegment[] | null
  healthSleepDurationMin?: number | null
  selectedDate: string
  onSelectDate: (isoDate: string) => void
  onOpenQuickLog?: (action: QuickLogAction) => void
}

const MACRO_ROWS = [
  { code: 'protein', label: 'Protein', tone: 'protein' },
  { code: 'carbohydrates', label: 'Carbs', tone: 'carbs' },
  { code: 'fat', label: 'Fat', tone: 'fat' },
] as const

export default function DashboardView({
  me,
  summary,
  weightHistory,
  wellness = null,
  stepsTrend = [],
  healthStepsToday = null,
  restingHrBpm = null,
  hrvMs = null,
  sleepStages = null,
  healthSleepDurationMin = null,
  selectedDate,
  onSelectDate,
  onOpenQuickLog,
}: Props) {
  const name = me?.displayName?.trim() || 'there'
  const today = formatLocalDate()
  const dayTitle = selectedDate === today ? 'Today' : formatDiaryDayLabel(selectedDate, today)
  const weekDays = buildWeekStrip(selectedDate, (iso) => formatDiaryDayLabel(iso, today))

  const energy = summary.totals.find((item) => item.code === 'energy_kcal')
  const remaining =
    energy?.target != null ? Math.max(0, energy.target - energy.amount) : null
  const caloriePercent = energy?.target
    ? Math.min(100, Math.round((energy.amount / energy.target) * 100))
    : 0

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
  const activeTarget = wellness?.targets.activeMinutes ?? 45
  const sleepTargetMin = wellness?.targets.sleepMin ?? 480

  const activity = wellness?.activity ?? null
  const sleep = wellness?.sleep ?? null
  const stepsToday = activity?.steps ?? healthStepsToday ?? null
  const sleepDurationMin = sleep?.durationMin ?? healthSleepDurationMin ?? null

  const stepsPercent =
    stepsToday != null && stepsTarget > 0
      ? Math.min(100, Math.round((stepsToday / stepsTarget) * 100))
      : 0
  const activePercent =
    activity?.activeMinutes != null && activeTarget > 0
      ? Math.min(100, Math.round((activity.activeMinutes / activeTarget) * 100))
      : 0
  const waterAmount = summary.water.amountMl
  const waterTarget = summary.water.targetMl ?? 2500
  const waterPercent =
    waterTarget > 0 ? Math.min(100, Math.round((waterAmount / waterTarget) * 100)) : 0

  const microHighlights = pickMicroHighlights(summary.totals)

  return (
    <main className="mobile-page preview-summary-page preview-mid-dashboard">
      <header className="screen-header preview-summary-header">
        <div>
          <h1>Good morning, {name}</h1>
          <p>{dayTitle}</p>
        </div>
        <div className="avatar" aria-label="Profile">
          {me?.avatarUrl ? <img src={me.avatarUrl} alt="" /> : <span aria-hidden>NT</span>}
        </div>
      </header>

      <div className="day-strip" role="group" aria-label="This week">
        {weekDays.map((day) => (
          <button
            key={day.iso}
            type="button"
            className={`day-strip-item${day.active ? ' is-active' : ''}`}
            aria-current={day.active ? 'date' : undefined}
            aria-label={day.accessibleLabel}
            aria-pressed={day.active}
            onClick={() => onSelectDate(day.iso)}
          >
            <span className="day-strip-weekday">{day.weekday}</span>
            <span className="day-strip-date">{day.day}</span>
          </button>
        ))}
      </div>

      {/* 1. Nutrition */}
      <DashboardCard
        density="hero"
        title="Nutrition"
        eyebrow="Calories"
        action={
          <Link className="card-action" to="/analytics">
            Details
          </Link>
        }
      >
        <div className="mid-nutrition-grid" aria-label="Calories and macros">
          <div className="mid-nutrition-ring-wrap">
            <ProgressRing
              label={remaining != null ? 'Calories left' : 'Calories logged'}
              percent={caloriePercent}
              value={
                remaining != null
                  ? formatInt(remaining)
                  : formatInt(energy?.amount ?? 0)
              }
              tone="calories"
            />
            <span className="mid-ring-caption">
              {energy?.target != null
                ? `${formatInt(energy.amount)} / ${formatInt(energy.target)} kcal`
                : `${formatInt(energy?.amount ?? 0)} kcal`}
            </span>
          </div>

          <ul className="mid-macro-list" aria-label="Macros left">
            {MACRO_ROWS.map((macro) => {
              const total = summary.totals.find((item) => item.code === macro.code)
              const amount = total?.amount ?? 0
              const target = total?.target ?? null
              const left = target != null ? Math.max(0, target - amount) : amount
              const percent = target ? Math.min(100, Math.round((amount / target) * 100)) : 0
              return (
                <li
                  key={macro.code}
                  className={`mid-macro-item mid-macro-item-${macro.tone}`}
                >
                  <div className="mid-macro-head">
                    <span className="mid-macro-name">{macro.label}</span>
                    <strong className="mid-macro-val">
                      {target != null ? `${formatInt(left)}g left` : `${formatInt(amount)}g`}
                    </strong>
                  </div>
                  <div
                    className="mid-mini-track"
                    role="progressbar"
                    aria-label={`${macro.label} target progress`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={percent}
                    aria-valuetext={
                      target != null
                        ? `${formatInt(amount)} of ${formatInt(target)} g`
                        : `${formatInt(amount)} g`
                    }
                  >
                    <div className="mid-mini-fill" style={{ width: `${percent}%` }} />
                  </div>
                </li>
              )
            })}
          </ul>
        </div>
      </DashboardCard>

      {/* 2. Health */}
      <DashboardCard
        density="insight"
        icon={
          <span className="card-icon card-icon-health" aria-hidden="true">
            <IconHeart />
          </span>
        }
        title="Health"
        eyebrow="Activity & hydration"
        action={
          <Link className="card-action card-action-health" to="/health">
            Details
          </Link>
        }
      >
        {stepsToday != null ? (
          <div className="mid-health-hero">
            <div>
              <p className="summary-domain-value">
                {formatInt(stepsToday)} <span className="mid-unit">steps</span>
              </p>
              <p className="summary-domain-sub">
                {stepsToday >= stepsTarget
                  ? `Goal of ${formatInt(stepsTarget)} reached`
                  : `${formatInt(stepsTarget - stepsToday)} left of ${formatInt(stepsTarget)}`}
              </p>
              {stepsTrend.length > 0 && (
                <div className="mid-steps-spark">
                  <Sparkline label="7-day steps trend" points={stepsTrend} tone="health" />
                  <span className="mid-spark-caption">7d</span>
                </div>
              )}
            </div>
            <MacroMiniRing
              label="Steps goal"
              value={`${stepsPercent}%`}
              percent={stepsPercent}
              tone="health"
            />
          </div>
        ) : (
          <div className="wellness-empty-inline">
            <div>
              <p className="wellness-empty-title">No steps yet</p>
              <p className="wellness-empty-copy">Log your first walk to track daily movement.</p>
              {stepsTrend.length > 0 && (
                <div className="mid-steps-spark">
                  <Sparkline label="7-day steps trend" points={stepsTrend} tone="health" />
                  <span className="mid-spark-caption">7d</span>
                </div>
              )}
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
              <Link to="/health" className="btn btn-secondary btn-compact">
                Log steps
              </Link>
            )}
          </div>
        )}

        <div className="mid-tile-grid" aria-label="Secondary health metrics">
          <div className="mid-tile mid-tile-activity">
            <div className="mid-tile-head">
              <span className="mid-tile-icon" aria-hidden="true">
                <IconBolt />
              </span>
              <span className="mid-tile-label">Active</span>
            </div>
            <strong className="mid-tile-value">
              {activity?.activeMinutes != null ? `${activity.activeMinutes} min` : '—'}
            </strong>
            <div
              className="mid-mini-track"
              role="progressbar"
              aria-label="Active minutes"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={activePercent}
            >
              <div className="mid-mini-fill" style={{ width: `${activePercent}%` }} />
            </div>
          </div>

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

          <div className="mid-tile mid-tile-health">
            <div className="mid-tile-head">
              <span className="mid-tile-icon" aria-hidden="true">
                <IconHeart />
              </span>
              <span className="mid-tile-label">Resting HR</span>
            </div>
            <strong className="mid-tile-value">
              {restingHrBpm != null ? `${formatOneDecimal(restingHrBpm)} bpm` : '—'}
            </strong>
            <span className="mid-tile-sub">
              {hrvMs != null
                ? `HRV ${formatOneDecimal(hrvMs)} ms`
                : restingHrBpm != null
                  ? 'Latest reading'
                  : 'No reading'}
            </span>
          </div>
        </div>
      </DashboardCard>

      {/* 3. Sleep */}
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
          <Link className="card-action card-action-sleep" to="/sleep">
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
                {sleep && (
                  <div className="wellness-meta-row mid-sleep-chips">
                    <span className="wellness-meta-chip wellness-meta-chip-sleep">
                      Bed {sleep.bedtime}
                    </span>
                    <span className="wellness-meta-chip wellness-meta-chip-sleep">
                      Wake {sleep.wakeTime}
                    </span>
                  </div>
                )}
              </div>
              {sleep?.qualityScore != null ? (
                <MacroMiniRing
                  label={`Quality · ${sleep.qualityLabel || sleepQualityLabel(sleep.qualityScore)}`}
                  value={`${sleep.qualityScore}`}
                  percent={sleep.qualityScore}
                  tone="sleep"
                />
              ) : (
                <MacroMiniRing
                  label="Goal"
                  value={`${Math.min(100, Math.round((sleepDurationMin / sleepTargetMin) * 100))}%`}
                  percent={Math.min(100, Math.round((sleepDurationMin / sleepTargetMin) * 100))}
                  tone="sleep"
                />
              )}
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
              <Link to="/sleep" className="btn btn-secondary btn-compact">
                Log sleep
              </Link>
            )}
          </div>
        )}
      </DashboardCard>

      {/* 4. At a glance */}
      <DashboardCard
        density="insight"
        icon={<IconLeaf />}
        title="At a glance"
        eyebrow="Insights"
        action={
          <Link className="card-action" to="/analytics">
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
              <p className="mid-tile-sub">Log meals to see vitamin and mineral highlights.</p>
            )}
          </div>
        </div>
      </DashboardCard>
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
