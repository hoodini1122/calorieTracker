import { useState } from 'react'
import { Link } from 'react-router-dom'
import { buildMicronutrientRows } from '../../diary/nutritionDashboard'
import { DashboardCard } from '../../ui/Card'
import {
  IconBolt,
  IconDroplet,
  IconHeart,
  IconLeaf,
  IconMoon,
  IconScale,
} from '../../ui/Icons'
import {
  MacroMiniRing,
  ProgressRing,
  SleepStagesBar,
  Sparkline,
} from '../../ui/MiniCharts'
import {
  PREVIEW_WEIGHT_HISTORY,
  WELLNESS_PREVIEW_DAYS,
  formatDuration,
  formatInt,
} from './mockWellnessData'
import PreviewQuickAddDock from './PreviewQuickAddDock'

const MACRO_ROWS = [
  { code: 'protein', label: 'Protein', tone: 'protein' },
  { code: 'carbohydrates', label: 'Carbs', tone: 'carbs' },
  { code: 'fat', label: 'Fat', tone: 'fat' },
] as const

export default function PreviewDashboardPage() {
  const [selectedIndex, setSelectedIndex] = useState(WELLNESS_PREVIEW_DAYS.length - 1)

  const day = WELLNESS_PREVIEW_DAYS[selectedIndex]
  const energy = day.summary.totals.find((item) => item.code === 'energy_kcal')
  const caloriesRemaining =
    energy?.target != null ? Math.max(0, energy.target - energy.amount) : null
  const caloriePercent = energy?.target
    ? Math.min(100, Math.round((energy.amount / energy.target) * 100))
    : 0

  const latestWeightKg = PREVIEW_WEIGHT_HISTORY[PREVIEW_WEIGHT_HISTORY.length - 1].weightKg
  const firstWeightKg = PREVIEW_WEIGHT_HISTORY[0].weightKg
  const weightDelta = latestWeightKg - firstWeightKg
  const weightPoints = PREVIEW_WEIGHT_HISTORY.map((item) => item.weightKg)

  const stepsPercent = Math.min(100, Math.round((day.health.steps / day.health.stepsTarget) * 100))
  const stepsRemaining = Math.max(0, day.health.stepsTarget - day.health.steps)
  const activePercent = Math.min(
    100,
    Math.round((day.health.activeMin / day.health.activeTarget) * 100),
  )
  const waterPercent = Math.min(
    100,
    Math.round((day.health.waterMl / day.health.waterTargetMl) * 100),
  )
  const stepsTrend = WELLNESS_PREVIEW_DAYS.map((entry) => entry.health.steps)

  const microHighlights = pickMicroHighlights(day.summary.totals)

  return (
    <main className="mobile-page preview-summary-page preview-mid-dashboard">
      <div className="preview-banner" role="status">
        <span>Preview data · 3-domain daily summary</span>
        <Link to="/preview">All previews</Link>
      </div>

      <header className="screen-header preview-summary-header">
        <div>
          <h1>Good morning, Alex</h1>
          <p>
            {day.dayLabel} · {day.stateTag}
          </p>
        </div>
        <div className="avatar" aria-label="Profile">
          <span aria-hidden>NT</span>
        </div>
      </header>

      <div className="day-strip" role="group" aria-label="This week">
        {WELLNESS_PREVIEW_DAYS.map((entry, index) => {
          const active = index === selectedIndex
          return (
            <button
              key={entry.date}
              type="button"
              className={`day-strip-item${active ? ' is-active' : ''}`}
              aria-current={active ? 'date' : undefined}
              aria-label={entry.dayLabel}
              aria-pressed={active}
              onClick={() => setSelectedIndex(index)}
            >
              <span className="day-strip-weekday">{entry.weekday}</span>
              <span className="day-strip-date">{entry.dayNumber}</span>
            </button>
          )
        })}
      </div>

      {/* 1. Nutrition: asymmetric hero (big ring left | 3 macro bars right) */}
      <DashboardCard
        density="hero"
        title="Nutrition"
        eyebrow="Calories · Existing API"
        action={
          <div className="wellness-card-header-actions">
            <span className="preview-badge preview-badge-existing">API</span>
            <Link className="card-action" to="/preview/analytics">
              Details
            </Link>
          </div>
        }
      >
        <div className="mid-nutrition-grid" aria-label="Calories and macros">
          <div className="mid-nutrition-ring-wrap">
            <ProgressRing
              label={caloriesRemaining != null ? 'Calories left' : 'Calories logged'}
              percent={caloriePercent}
              value={
                caloriesRemaining != null
                  ? formatInt(caloriesRemaining)
                  : formatInt(energy?.amount ?? 0)
              }
              tone="calories"
            />
            <span className="mid-ring-caption">
              {formatInt(energy?.amount ?? 0)} / {formatInt(energy?.target ?? 0)} kcal
            </span>
          </div>

          <ul className="mid-macro-list" aria-label="Macros left">
            {MACRO_ROWS.map((macro) => {
              const total = day.summary.totals.find((item) => item.code === macro.code)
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
                    aria-valuetext={`${formatInt(amount)} of ${formatInt(target ?? 0)} g`}
                  >
                    <div className="mid-mini-fill" style={{ width: `${percent}%` }} />
                  </div>
                </li>
              )
            })}
          </ul>
        </div>
      </DashboardCard>

      {/* 2. Health: steps hero + inline 7d sparkline + compact 2x2 secondary grid */}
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
          <div className="wellness-card-header-actions">
            <span className="preview-badge preview-badge-mock">Preview</span>
            <Link className="card-action card-action-health" to="/preview/health">
              Details
            </Link>
          </div>
        }
      >
        <div className="mid-health-hero">
          <div>
            <p className="summary-domain-value">
              {formatInt(day.health.steps)} <span className="mid-unit">steps</span>
            </p>
            <p className="summary-domain-sub">
              {stepsRemaining === 0
                ? `Goal of ${formatInt(day.health.stepsTarget)} reached`
                : `${formatInt(stepsRemaining)} left of ${formatInt(day.health.stepsTarget)}`}
            </p>
            <div className="mid-steps-spark">
              <Sparkline label="7-day steps trend" points={stepsTrend} tone="health" />
              <span className="mid-spark-caption">7d</span>
            </div>
          </div>
          <MacroMiniRing
            label="Steps goal"
            value={`${stepsPercent}%`}
            percent={stepsPercent}
            tone="health"
          />
        </div>

        <div className="mid-tile-grid" aria-label="Secondary health metrics">
          <div className="mid-tile mid-tile-activity">
            <div className="mid-tile-head">
              <span className="mid-tile-icon" aria-hidden="true">
                <IconBolt />
              </span>
              <span className="mid-tile-label">Active</span>
            </div>
            <strong className="mid-tile-value">{day.health.activeMin} min</strong>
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
              <span className="mid-tile-label">Water (API)</span>
            </div>
            <strong className="mid-tile-value">{formatInt(day.health.waterMl)} ml</strong>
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
              <span className="mid-tile-label">Weight (API)</span>
            </div>
            <strong className="mid-tile-value">{latestWeightKg.toFixed(1)} kg</strong>
            <span className="mid-tile-sub">Latest check-in</span>
          </div>

          <div className="mid-tile mid-tile-health">
            <div className="mid-tile-head">
              <span className="mid-tile-icon" aria-hidden="true">
                <IconHeart />
              </span>
              <span className="mid-tile-label">Resting HR</span>
            </div>
            <strong className="mid-tile-value">{day.health.rhrBpm} bpm</strong>
            <span className="mid-tile-sub">HRV {day.health.hrvMs} ms</span>
          </div>
        </div>
      </DashboardCard>

      {/* 3. Sleep: duration + quality ring + chips + compact stages bar */}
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
          <div className="wellness-card-header-actions">
            <span className="preview-badge preview-badge-mock">Preview</span>
            <Link className="card-action card-action-sleep" to="/preview/sleep">
              Details
            </Link>
          </div>
        }
      >
        <div className="mid-sleep-hero">
          <div>
            <p className="summary-domain-value">{formatDuration(day.sleep.durationMin)}</p>
            <p className="summary-domain-sub">
              Goal {formatDuration(day.sleep.targetMin)} · {day.sleep.qualityLabel}
            </p>
            <div className="wellness-meta-row mid-sleep-chips">
              <span className="wellness-meta-chip wellness-meta-chip-sleep">
                Bed {day.sleep.bedtime}
              </span>
              <span className="wellness-meta-chip wellness-meta-chip-sleep">
                Wake {day.sleep.wakeTime}
              </span>
            </div>
          </div>
          <MacroMiniRing
            label={`Quality · ${day.sleep.qualityLabel}`}
            value={`${day.sleep.qualityScore}`}
            percent={day.sleep.qualityScore}
            tone="sleep"
          />
        </div>
        <div className="mid-sleep-stages-wrap">
          <SleepStagesBar label="Last night sleep stages" stages={day.sleep.stages} compact />
        </div>
      </DashboardCard>

      {/* 4. Combined At-a-glance Insights card (weight sparkline + micro highlights) */}
      <DashboardCard
        density="insight"
        icon={<IconLeaf />}
        title="At a glance"
        eyebrow="Insights · Existing API"
        action={
          <Link className="card-action" to="/preview/analytics">
            Details
          </Link>
        }
      >
        <div className="mid-insights-grid" aria-label="At a glance insights">
          <div className="mid-insight-box">
            <div className="mid-insight-head">
              <span className="mid-tile-label">Weight · 30d</span>
              <strong className="mid-insight-delta">
                {weightDelta > 0 ? '+' : ''}
                {weightDelta.toFixed(1)} kg
              </strong>
            </div>
            <p className="mid-insight-value">{latestWeightKg.toFixed(1)} kg</p>
            <div className="mid-insight-spark">
              <Sparkline label="30-day weight sparkline" points={weightPoints} />
            </div>
          </div>

          <div className="mid-insight-box">
            <span className="mid-tile-label">Micronutrients</span>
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
          </div>
        </div>
      </DashboardCard>

      <PreviewQuickAddDock />
    </main>
  )
}

function pickMicroHighlights(totals: (typeof WELLNESS_PREVIEW_DAYS)[number]['summary']['totals']) {
  const all = [
    ...buildMicronutrientRows(totals, 'vitamin'),
    ...buildMicronutrientRows(totals, 'mineral'),
  ]
  const sorted = [...all].sort((a, b) => a.percent - b.percent)
  const lowestTwo = sorted.slice(0, 2)
  const highest = sorted[sorted.length - 1]
  return highest && !lowestTwo.some((row) => row.code === highest.code)
    ? [...lowestTwo, highest]
    : sorted.slice(0, 3)
}
