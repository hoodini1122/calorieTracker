import { useState } from 'react'
import { Link } from 'react-router-dom'
import { DashboardCard, MetricCard } from '../../ui/Card'
import { IconMoon } from '../../ui/Icons'
import {
  MacroMiniRing,
  RangeBandBar,
  SleepStagesBar,
  Sparkline,
} from '../../ui/MiniCharts'
import { WELLNESS_PREVIEW_DAYS, formatDuration } from './mockWellnessData'
import PreviewQuickAddDock from './PreviewQuickAddDock'

export default function PreviewSleepPage() {
  const [selectedIndex, setSelectedIndex] = useState(WELLNESS_PREVIEW_DAYS.length - 1)
  const sleep = WELLNESS_PREVIEW_DAYS[selectedIndex].sleep

  const avgDurationMin = Math.round(
    WELLNESS_PREVIEW_DAYS.reduce((sum, d) => sum + d.sleep.durationMin, 0) /
      WELLNESS_PREVIEW_DAYS.length,
  )
  const avgQuality = Math.round(
    WELLNESS_PREVIEW_DAYS.reduce((sum, d) => sum + d.sleep.qualityScore, 0) /
      WELLNESS_PREVIEW_DAYS.length,
  )
  const awakeMin = sleep.stages.find((stage) => stage.code === 'awake')?.minutes ?? 0
  const timeInBedMin = sleep.durationMin + awakeMin
  const debtMin = Math.max(0, sleep.targetMin - sleep.durationMin)
  const qualityTrend = WELLNESS_PREVIEW_DAYS.map((d) => d.sleep.qualityScore)
  const durationTrend = WELLNESS_PREVIEW_DAYS.map((d) => d.sleep.durationMin)

  return (
    <main className="mobile-page wellness-domain-page">
      <div className="preview-banner" role="status">
        <span>Preview data · Sleep domain (planned API)</span>
        <Link to="/preview">All previews</Link>
      </div>

      <header className="screen-header">
        <div>
          <h1>Sleep</h1>
          <p>{sleep.dayLabel}</p>
        </div>
        <span className="card-icon card-icon-sleep" aria-hidden="true">
          <IconMoon />
        </span>
      </header>

      <nav className="preview-domain-nav" aria-label="Preview domains">
        <Link className="preview-domain-pill" to="/preview/dashboard">
          Today
        </Link>
        <Link className="preview-domain-pill preview-domain-pill-health" to="/preview/health">
          Health
        </Link>
        <span className="preview-domain-pill preview-domain-pill-sleep is-active" aria-current="page">
          Sleep
        </span>
      </nav>

      <div className="day-strip" role="group" aria-label="Last 7 nights">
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
        title="Sleep duration"
        eyebrow="Night summary"
        action={<span className="preview-badge preview-badge-mock">Preview</span>}
      >
        <div className="wellness-hero-split">
          <div>
            <p className="wellness-hero-value">{formatDuration(sleep.durationMin)}</p>
            <p className="wellness-hero-sub">
              Target {formatDuration(sleep.targetMin)} · {sleep.qualityLabel} recovery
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
            label={`Quality · ${sleep.qualityLabel}`}
            value={`${sleep.qualityScore}`}
            percent={sleep.qualityScore}
            tone="sleep"
          />
        </div>
      </DashboardCard>

      <DashboardCard
        density="insight"
        icon={<span className="card-icon card-icon-sleep"><IconMoon /></span>}
        title="Sleep stages"
        eyebrow="Optional breakdown"
      >
        <SleepStagesBar label="Sleep stages" stages={sleep.stages} />
      </DashboardCard>

      <div className="wellness-metric-grid-3" aria-label="Sleep metrics">
        <MetricCard
          label="Time in bed"
          value={formatDuration(timeInBedMin)}
          tone="sleep"
        />
        <MetricCard
          label="7-night avg"
          value={formatDuration(avgDurationMin)}
          tone="sleep"
        />
        <MetricCard
          label="Sleep debt"
          value={debtMin === 0 ? 'None' : formatDuration(debtMin)}
          tone={debtMin > 60 ? 'fat' : 'sleep'}
        />
      </div>

      <DashboardCard
        density="insight"
        title="Schedule consistency"
        eyebrow="Target window · 23:00–07:00"
      >
        <RangeBandBar
          label="Consistency score"
          valueLabel={`${sleep.consistencyPercent}%`}
          percent={sleep.consistencyPercent}
          tone="sleep"
        />
      </DashboardCard>

      <DashboardCard
        density="insight"
        title="7-night trends"
        eyebrow={`Avg quality ${avgQuality} / 100`}
      >
        <div className="wellness-metric-grid">
          <div>
            <p className="card-eyebrow">Quality score</p>
            <Sparkline label="7-night sleep quality trend" points={qualityTrend} tone="sleep" />
          </div>
          <div>
            <p className="card-eyebrow">Duration</p>
            <Sparkline label="7-night sleep duration trend" points={durationTrend} tone="sleep" />
          </div>
        </div>
      </DashboardCard>

      <DashboardCard density="insight" title="Recovery note" eyebrow={sleep.qualityLabel}>
        <p className="wellness-note-copy">{sleep.note}</p>
      </DashboardCard>

      <PreviewQuickAddDock />
    </main>
  )
}
