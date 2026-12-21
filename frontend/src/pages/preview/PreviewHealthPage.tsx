import { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  buildWeightTrendAxisLabels,
  buildWeightTrendSeries,
} from '../../diary/nutritionDashboard'
import { DashboardCard, MetricCard } from '../../ui/Card'
import {
  IconBolt,
  IconDroplet,
  IconFootsteps,
  IconHeart,
  IconScale,
  IconSmile,
} from '../../ui/Icons'
import {
  MacroMiniRing,
  RangeBandBar,
  Sparkline,
  WeightTrendChart,
} from '../../ui/MiniCharts'
import {
  PREVIEW_HEIGHT_CM,
  PREVIEW_WEIGHT_HISTORY,
  WELLNESS_PREVIEW_DAYS,
  computeBmi,
  formatInt,
} from './mockWellnessData'
import PreviewQuickAddDock from './PreviewQuickAddDock'

export default function PreviewHealthPage() {
  const [selectedIndex, setSelectedIndex] = useState(WELLNESS_PREVIEW_DAYS.length - 1)
  const day = WELLNESS_PREVIEW_DAYS[selectedIndex]
  const health = day.health

  const stepsPercent = Math.min(100, Math.round((health.steps / health.stepsTarget) * 100))
  const stepsRemaining = Math.max(0, health.stepsTarget - health.steps)
  const activePercent = Math.min(100, Math.round((health.activeMin / health.activeTarget) * 100))
  const waterPercent = Math.min(100, Math.round((health.waterMl / health.waterTargetMl) * 100))
  const latestWeightKg = PREVIEW_WEIGHT_HISTORY[PREVIEW_WEIGHT_HISTORY.length - 1].weightKg
  const bmi = computeBmi(latestWeightKg, PREVIEW_HEIGHT_CM)
  const stepsTrend = WELLNESS_PREVIEW_DAYS.map((d) => d.health.steps)
  const rhrTrend = WELLNESS_PREVIEW_DAYS.map((d) => d.health.rhrBpm)

  return (
    <main className="mobile-page wellness-domain-page">
      <div className="preview-banner" role="status">
        <span>Preview data · Water &amp; Weight exist in API; activity &amp; biometrics are mock</span>
        <Link to="/preview">All previews</Link>
      </div>

      <header className="screen-header">
        <div>
          <h1>Health</h1>
          <p>{day.dayLabel}</p>
        </div>
        <span className="card-icon card-icon-health" aria-hidden="true">
          <IconHeart />
        </span>
      </header>

      <nav className="preview-domain-nav" aria-label="Preview domains">
        <Link className="preview-domain-pill" to="/preview/dashboard">
          Today
        </Link>
        <span className="preview-domain-pill preview-domain-pill-health is-active" aria-current="page">
          Health
        </span>
        <Link className="preview-domain-pill preview-domain-pill-sleep" to="/preview/sleep">
          Sleep
        </Link>
      </nav>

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

      <DashboardCard
        density="hero"
        title="Steps"
        eyebrow="Movement · Preview"
        action={<span className="preview-badge preview-badge-mock">Preview</span>}
      >
        <div className="wellness-hero-split">
          <div>
            <p className="wellness-hero-value">{formatInt(health.steps)}</p>
            <p className="wellness-hero-sub">
              {stepsRemaining === 0
                ? `Goal of ${formatInt(health.stepsTarget)} reached`
                : `${formatInt(stepsRemaining)} left of ${formatInt(health.stepsTarget)}`}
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
      </DashboardCard>

      <div className="wellness-metric-grid" aria-label="Daily health metrics">
        <MetricCard
          label={`Active minutes · of ${health.activeTarget} min`}
          value={`${health.activeMin} min`}
          tone="activity"
          progress={activePercent}
          icon={<IconBolt />}
        />
        <MetricCard
          label={`Water (Existing API) · of ${formatInt(health.waterTargetMl)} ml`}
          value={`${formatInt(health.waterMl)} ml`}
          tone="hydration"
          progress={waterPercent}
          icon={<IconDroplet />}
        />
        <MetricCard
          label="Weight (Existing API)"
          value={`${latestWeightKg.toFixed(1)} kg`}
          tone="neutral"
          icon={<IconScale />}
        />
        <MetricCard
          label={`BMI · ${PREVIEW_HEIGHT_CM} cm`}
          value={bmi}
          tone="health"
          icon={<IconFootsteps />}
        />
      </div>

      <DashboardCard
        density="insight"
        icon={<span className="card-icon card-icon-health"><IconScale /></span>}
        title="Weight trend"
        eyebrow="30 days"
        action={<span className="preview-badge preview-badge-existing">Existing API</span>}
      >
        <div className="weight-layout">
          <div className="weight-layout-meta">
            <p className="weight-value">{latestWeightKg.toFixed(1)} kg</p>
            <p className="weight-sub">Down 1.4 kg in 3 weeks</p>
          </div>
          <div className="weight-chart">
            <WeightTrendChart
              label="Weight trend"
              points={buildWeightTrendSeries(PREVIEW_WEIGHT_HISTORY)}
              xLabels={buildWeightTrendAxisLabels()}
            />
          </div>
        </div>
      </DashboardCard>

      <DashboardCard
        density="insight"
        icon={<span className="card-icon card-icon-health"><IconHeart /></span>}
        title="Optional biometrics"
        eyebrow="Wearable & check-in"
        action={<span className="preview-badge preview-badge-mock">Preview</span>}
      >
        <div className="wellness-metric-grid-3">
          <MetricCard
            label="Resting HR"
            value={`${health.rhrBpm} bpm`}
            tone="health"
            icon={<IconHeart />}
          />
          <MetricCard
            label="HRV"
            value={`${health.hrvMs} ms`}
            tone="activity"
          />
          <MetricCard
            label={`Mood · ${health.moodLabel}`}
            value={`${health.moodScore} / 5`}
            tone="neutral"
            icon={<IconSmile />}
          />
        </div>
        <div className="wellness-metric-grid" style={{ marginTop: '0.75rem' }}>
          <div>
            <p className="card-eyebrow">7-day steps</p>
            <Sparkline label="7-day steps trend" points={stepsTrend} tone="health" />
          </div>
          <div>
            <p className="card-eyebrow">7-day resting HR</p>
            <Sparkline label="7-day resting heart rate trend" points={rhrTrend} tone="activity" />
          </div>
        </div>
        <div className="wellness-biometric-meta">
          <span>{health.note}</span>
        </div>
      </DashboardCard>

      <PreviewQuickAddDock />
    </main>
  )
}
