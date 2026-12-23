import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { fetchDiarySummary, fetchGoals } from '../api/client'
import { formatDiaryDayLabel, formatLocalDate } from '../diary/formatDay'
import { mergeSummaryWithGoals } from '../diary/mergeSummaryGoals'
import {
  buildDailyNutrientRows,
  buildOtherNutrientRows,
  type DailyNutrientRow,
} from '../diary/nutritionPreview'
import { DateControl, ProgressBar } from '../ui/v5'
import { IconArrowLeft, IconSliders } from '../ui/v5/v5Icons'

type RangeKey = 'today' | '7d' | '30d'

const VITAMIN_PRIORITY = ['vitamin_a', 'vitamin_c', 'vitamin_d', 'vitamin_b12']
const MINERAL_PRIORITY = ['calcium', 'iron', 'potassium', 'zinc']

function sortNutrientRows(rows: DailyNutrientRow[], priorityOrder: string[]): DailyNutrientRow[] {
  const rank = (row: DailyNutrientRow) => {
    const idx = priorityOrder.indexOf(row.code)
    if (idx !== -1) return idx
    return row.unavailable ? 200 : 100
  }
  return [...rows].sort((a, b) => rank(a) - rank(b))
}

function formatUnit(unit: string): string {
  return unit === 'ug' ? 'µg' : unit
}

function NutrientGroupCard({
  title,
  rows,
  barColor,
  showUnavailable,
  rightLabel = 'Intake / goal',
}: {
  title: string
  rows: DailyNutrientRow[]
  barColor: string
  showUnavailable: boolean
  rightLabel?: string
}) {
  const visible = showUnavailable ? rows : rows.filter((r) => !r.unavailable)
  if (visible.length === 0) return null

  return (
    <section aria-labelledby={`nutrient-group-${title.toLowerCase()}`}>
      <div className="v5-nutrient-section-head">
        <h2 id={`nutrient-group-${title.toLowerCase()}`}>{title}</h2>
        <span>{rightLabel}</span>
      </div>
      <div className="v5-nutrient-group">
        {visible.map((row) => {
          const pct = row.percent != null ? Math.round(row.percent) : null
          const intakeGoalText =
            row.target != null && row.amount != null
              ? `${formatNum(row.amount)} / ${formatNum(row.target)} ${formatUnit(row.unit)}`
              : row.amountLabel

          return (
            <div
              key={row.code}
              className="v5-nutrient-row"
              data-nutrient-code={row.code}
              data-nutrient-state={
                row.unavailable ? 'unavailable' : row.isMeasuredZero ? 'zero' : 'measured'
              }
            >
              <div className="v5-nutrient-row-head">
                <span className="v5-nutrient-row-name">{row.label}</span>
                {row.unavailable ? (
                  <span className="v5-nutrient-badge">Unavailable</span>
                ) : (
                  <span className="v5-nutrient-row-right">
                    <span className="v5-nutrient-row-val">{intakeGoalText}</span>
                    {pct != null && <span className="v5-nutrient-row-pct">{pct}%</span>}
                  </span>
                )}
              </div>
              {row.unavailable ? (
                row.target != null ? (
                  <span className="v5-metric-card-sub">
                    Target: {formatNum(row.target)} {formatUnit(row.unit)} · Not reported for logged foods
                  </span>
                ) : null
              ) : row.target != null && row.percent != null ? (
                <ProgressBar
                  value={row.amount ?? 0}
                  max={row.target}
                  label={row.label}
                  color={barColor}
                  height={6}
                />
              ) : null}
            </div>
          )
        })}
      </div>
    </section>
  )
}

function formatNum(value: number): string {
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(value)
}

export default function DailyNutrientsPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const today = formatLocalDate()
  const initialDate = searchParams.get('date') || today
  const [selectedDate, setSelectedDate] = useState(initialDate)
  const [range, setRange] = useState<RangeKey>('today')
  const [showUnavailable, setShowUnavailable] = useState(true)

  const summaryQuery = useQuery({
    queryKey: ['diary-summary', selectedDate],
    queryFn: () => fetchDiarySummary(selectedDate),
  })
  const goalsQuery = useQuery({
    queryKey: ['goals'],
    queryFn: fetchGoals,
  })

  function changeDate(nextDate: string) {
    setSelectedDate(nextDate)
    const next = new URLSearchParams(searchParams)
    next.set('date', nextDate)
    setSearchParams(next, { replace: true })
  }

  const merged = summaryQuery.data
    ? mergeSummaryWithGoals({ ...summaryQuery.data, date: selectedDate }, goalsQuery.data)
    : null

  const vitamins = merged
    ? sortNutrientRows(buildDailyNutrientRows(merged.totals, 'vitamin'), VITAMIN_PRIORITY)
    : []
  const minerals = merged
    ? sortNutrientRows(buildDailyNutrientRows(merged.totals, 'mineral'), MINERAL_PRIORITY)
    : []
  const others = merged ? buildOtherNutrientRows(merged.totals) : []

  const subtitle =
    range === 'today'
      ? 'Intake compared with your daily targets'
      : range === '7d'
        ? '7-day daily average compared with your targets'
        : '30-day daily average compared with your targets'

  return (
    <main className="v5-nutrients-page v5-domain-nutrition">
      <header className="v5-nutrition-detail-header">
        <Link
          to={`/diary?date=${encodeURIComponent(selectedDate)}`}
          className="v5-circle-btn"
          aria-label="Back to nutrition"
        >
          <IconArrowLeft />
        </Link>
        <h1 className="v5-nutrition-detail-title">Daily nutrients</h1>
        <button
          type="button"
          className="v5-circle-btn"
          aria-label={showUnavailable ? 'Hide unavailable nutrients' : 'Show all nutrients'}
          aria-pressed={!showUnavailable}
          onClick={() => setShowUnavailable((v) => !v)}
        >
          <IconSliders />
        </button>
      </header>

      <div
        className="v5-segment v5-segment--nutrition"
        role="tablist"
        aria-label="Nutrient period"
      >
        {[
          { key: 'today' as const, label: 'Today' },
          { key: '7d' as const, label: '7 days' },
          { key: '30d' as const, label: '30 days' },
        ].map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={range === item.key}
            className={`v5-segment-btn ${range === item.key ? 'is-selected' : ''}`.trim()}
            onClick={() => setRange(item.key)}
          >
            {item.label}
          </button>
        ))}
      </div>

      <p className="v5-nutrients-subtitle">{subtitle}</p>

      {(summaryQuery.isLoading || goalsQuery.isLoading) && <p>Loading nutrients…</p>}
      {(summaryQuery.error || goalsQuery.error) && (
        <p className="error">
          {((summaryQuery.error ?? goalsQuery.error) as Error).message}
        </p>
      )}

      {merged && (() => {
        const measuredVitamins = vitamins.filter((r) => !r.unavailable)
        const measuredMinerals = minerals.filter((r) => !r.unavailable)
        const unavailableRows = showUnavailable
          ? [...vitamins, ...minerals].filter((r) => r.unavailable)
          : []
        const showVitaminsCard = measuredVitamins.length > 0 ? measuredVitamins : showUnavailable ? vitamins : []
        const showMineralsCard = measuredMinerals.length > 0 ? measuredMinerals : showUnavailable ? minerals : []
        return (
          <>
            <div style={{ minHeight: 'calc(100vh - 150px)' }}>
              <NutrientGroupCard
                title="Vitamins"
                rows={showVitaminsCard}
                barColor="var(--v5-nutrition-protein)"
                showUnavailable={showUnavailable}
              />
              <NutrientGroupCard
                title="Minerals"
                rows={showMineralsCard}
                barColor="var(--v5-nutrition-carbs)"
                showUnavailable={showUnavailable}
              />
              <NutrientGroupCard
                title="Other"
                rows={others}
                barColor="var(--v5-nutrition-fat)"
                showUnavailable={showUnavailable}
              />
            </div>
            {measuredVitamins.length > 0 && measuredMinerals.length > 0 && unavailableRows.length > 0 && (
              <NutrientGroupCard
                title="Not reported today"
                rows={unavailableRows}
                barColor="var(--v5-nutrition-track)"
                showUnavailable={true}
                rightLabel="Not logged"
              />
            )}
          </>
        )
      })()}

      <div style={{ display: 'flex', justifyContent: 'center', margin: '18px 0 8px' }}>
        <DateControl
          date={selectedDate}
          todayIso={today}
          maxDate={today}
          label={formatDiaryDayLabel(selectedDate, today)}
          onChange={changeDate}
        />
      </div>
    </main>
  )
}
