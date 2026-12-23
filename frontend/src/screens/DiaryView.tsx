import { Link } from 'react-router-dom'
import type { DaySummary, DiaryEntry, WaterLog, WeightLog } from '../api/client'
import {
  formatLocalDate,
  getMacroProgress,
  groupEntriesByMeal,
  mealLookupPath,
} from '../diary/formatDay'
import { buildMicronutrientRows, buildWeightTrend } from '../diary/nutritionDashboard'
import { resolveFoodThumbnail } from '../food/foodThumbnails'
import { buildOriginState } from '../navigation/origin'
import { ThemeToggleButton } from '../theme/theme'
import { DashboardCard } from '../ui/Card'
import { IconLeaf, IconScale } from '../ui/Icons'
import { MicroProgressGrid, Sparkline } from '../ui/MiniCharts'
import { HeaderDatePill } from '../ui/v5'
import {
  IconCheckCircle,
  IconChevronRight,
  IconPlus,
  IconScanBarcode,
  IconSearch,
  IconUtensils,
} from '../ui/v5/v5Icons'

type Props = {
  selectedDate?: string
  selectedDateLabel?: string
  summary: DaySummary
  entries: DiaryEntry[]
  waterLogs?: WaterLog[]
  weightHistory: WeightLog[]
  undoEntry?: DiaryEntry | null
  undoPending?: boolean
  onUndo?: () => void
  onSelectDate?: (isoDate: string) => void
  onDeleteEntry?: (id: string) => void
}

const PRIMARY_MEAL_ORDER = ['BREAKFAST', 'LUNCH', 'SNACK', 'DINNER'] as const

export default function DiaryView({
  selectedDate,
  summary,
  entries,
  weightHistory,
  undoEntry = null,
  undoPending = false,
  onUndo,
  onSelectDate,
}: Props) {
  const today = formatLocalDate()
  const activeDate = selectedDate || summary.date || today
  const energy = getMacroProgress(summary.totals, 'energy_kcal')
  const protein = getMacroProgress(summary.totals, 'protein')
  const carbs = getMacroProgress(summary.totals, 'carbohydrates')
  const fat = getMacroProgress(summary.totals, 'fat')
  const vitamins = buildMicronutrientRows(summary.totals, 'vitamin')
  const minerals = buildMicronutrientRows(summary.totals, 'mineral')
  const rawGroups = groupEntriesByMeal(entries)
  const groupsByType = new Map(rawGroups.map((g) => [g.mealType, g]))
  const orderedGroups = PRIMARY_MEAL_ORDER.map(
    (type) => groupsByType.get(type) ?? { mealType: type, entries: [] },
  )

  const primaryGroups = orderedGroups.filter((g) =>
    g.mealType === 'DINNER' ? g.entries.length > 0 : true,
  )
  const dinnerIfEmpty =
    orderedGroups.find((g) => g.mealType === 'DINNER' && g.entries.length === 0) ?? null

  const nutrientsPath = `/nutrition/nutrients?date=${encodeURIComponent(activeDate)}`
  const originState = buildOriginState(
    `/diary?date=${encodeURIComponent(activeDate)}`,
    { originDate: activeDate },
  )

  return (
    <main className={`v5-nutrition-page v5-domain-nutrition ${undoEntry ? 'v5-nutrition-page--saved' : ''}`.trim()}>
      <header className="v5-nutrition-header">
        <h1 className="v5-root-title">Nutrition</h1>
        <div className="v5-root-header-right">
          <ThemeToggleButton />
          <HeaderDatePill date={activeDate} maxDate={today} onChange={onSelectDate} />
        </div>
      </header>

      {/* Green Nutrition hero card (s11 / s32) */}
      <section className="v5-nutrition-hero" aria-label="Daily nutrition summary">
        <div className="v5-nutrition-hero-top">
          <p className="v5-nutrition-hero-value">
            {formatNumber(energy?.amount ?? 0)}
            <span className="v5-nutrition-hero-sub">
              {energy?.target != null ? `/ ${formatNumber(energy.target)} kcal` : 'kcal'}
            </span>
          </p>
          <Link to={nutrientsPath} state={originState} className="v5-nutrition-hero-nutrients-btn">
            Nutrients
            <IconChevronRight />
          </Link>
        </div>

        <div
          className="v5-nutrition-hero-track"
          role="progressbar"
          aria-label="Calories"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.min(100, Math.max(0, Math.round(energy?.percent ?? 0)))}
        >
          <div
            className="v5-nutrition-hero-fill"
            style={{ width: `${Math.min(100, Math.max(0, energy?.percent ?? 0))}%` }}
          />
        </div>

        <div className="v5-nutrition-hero-macros">
          {[
            { key: 'protein', label: 'Protein', m: protein },
            { key: 'carbs', label: 'Carbs', m: carbs },
            { key: 'fat', label: 'Fat', m: fat },
          ].map(({ key, label, m }) => (
            <div key={key} className="v5-nutrition-hero-macro">
              <span className="v5-nutrition-hero-macro-label">
                <span className={`v5-macro-dot v5-macro-dot--${key}`} aria-hidden="true" />
                {label}
              </span>
              <span className="v5-nutrition-hero-macro-val">
                <strong>{formatNumber(m?.amount ?? 0)} g</strong>
                {m?.target != null ? ` / ${formatNumber(m.target)} g` : ''}
              </span>
              <div
                className="v5-nutrition-hero-track"
                role="progressbar"
                aria-label={label}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.min(100, Math.max(0, Math.round(m?.percent ?? 0)))}
              >
                <div
                  className={`v5-nutrition-hero-fill v5-nutrition-hero-macro-fill--${key}`}
                  style={{ width: `${Math.min(100, Math.max(0, m?.percent ?? 0))}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* s32 replaces search/scan with a slim success + Undo strip */}
      {undoEntry ? (
        <div className="v5-undo-strip" role="status" aria-live="polite" data-testid="undo-entry-banner">
          <span className="v5-undo-strip-left">
            <IconCheckCircle />
            <span>{undoEntry.productName} added</span>
          </span>
          {onUndo && (
            <button
              type="button"
              className="v5-undo-btn"
              onClick={onUndo}
              disabled={undoPending}
            >
              {undoPending ? 'Undoing…' : 'Undo'}
            </button>
          )}
        </div>
      ) : (
        <div className="v5-nutrition-actions">
          <Link
            to="/lookup?mode=search"
            state={originState}
            className="v5-nutrition-search-link"
          >
            <IconSearch />
            <span>Search for a food</span>
          </Link>
          <Link
            to="/lookup?mode=barcode"
            state={originState}
            className="v5-nutrition-scan-link"
            aria-label="Scan barcode"
            title="Scan barcode"
          >
            <IconScanBarcode />
          </Link>
        </div>
      )}

      {/* Primary meal cards */}
      <div className="v5-meal-cards-fold">
        {primaryGroups.map((group) => {
          const mealKcal = group.entries.reduce(
            (sum, e) => sum + nutrientAmount(e, 'energy_kcal'),
            0,
          )
          return (
            <section
              className="v5-meal-card"
              key={group.mealType}
              data-meal-type={group.mealType}
            >
              <div className="v5-meal-card-head">
                <div className="v5-meal-card-title-group">
                  <h2 className="v5-meal-card-title">{mealLabel(group.mealType)}</h2>
                  {group.entries.length > 0 && (
                    <span className="v5-meal-card-subtotal">
                      {formatNumber(mealKcal)} kcal
                    </span>
                  )}
                </div>
                <Link
                  className="v5-meal-add-btn"
                  to={mealLookupPath(group.mealType)}
                  state={originState}
                  aria-label={`Add food to ${mealLabel(group.mealType)}`}
                >
                  <IconPlus />
                </Link>
              </div>
              {group.entries.length === 0 ? (
                <p className="v5-meal-empty">No entries yet.</p>
              ) : (
                <ul className="v5-food-list">
                  {group.entries.map((entry) => {
                    const thumb = resolveFoodThumbnail(entry.productName, entry.imageUrl)
                    const entryKcal = nutrientAmount(entry, 'energy_kcal')
                    const targetHref = entry.productId
                      ? `/products/${encodeURIComponent(entry.productId)}?meal=${entry.mealType}`
                      : undefined
                    const subText = formatEntrySubtitle(entry)
                    const inner = (
                      <>
                        {thumb ? (
                          <img className="v5-food-thumb" src={thumb} alt="" />
                        ) : (
                          <span className="v5-food-thumb v5-food-thumb--placeholder" aria-hidden="true">
                            <IconUtensils />
                          </span>
                        )}
                        <div className="v5-food-copy">
                          <span className="v5-food-name">{entry.productName}</span>
                          <span className="v5-food-sub">{subText}</span>
                        </div>
                        <span className="v5-food-kcal">
                          <strong>{formatNumber(entryKcal)}</strong> kcal
                        </span>
                      </>
                    )
                    return (
                      <li key={entry.id}>
                        {targetHref ? (
                          <Link className="v5-food-row" to={targetHref} state={originState}>
                            {inner}
                          </Link>
                        ) : (
                          <div className="v5-food-row">{inner}</div>
                        )}
                      </li>
                    )
                  })}
                </ul>
              )}
            </section>
          )
        })}
      </div>

      {/* Below the fold: empty Dinner + Vitamins + Minerals + Weight trend */}
      <div className="v5-nutrition-secondary-cards">
        {dinnerIfEmpty && (
          <section className="v5-meal-card" data-meal-type="DINNER">
            <div className="v5-meal-card-head">
              <h2 className="v5-meal-card-title">Dinner</h2>
              <Link
                className="v5-meal-add-btn"
                to={mealLookupPath('DINNER')}
                state={originState}
                aria-label="Add food to Dinner"
              >
                <IconPlus />
              </Link>
            </div>
            <p className="v5-meal-empty">No entries yet.</p>
          </section>
        )}

        <DashboardCard
          icon={<IconLeaf />}
          title="Vitamins"
          eyebrow="Targets"
          action={
            <Link to={nutrientsPath} state={originState} className="v5-nutrients-link">
              Daily nutrients
            </Link>
          }
        >
          <MicroProgressGrid rows={vitamins} />
        </DashboardCard>

        <DashboardCard
          icon={<IconLeaf />}
          title="Minerals"
          eyebrow="Targets"
          action={
            <Link to={nutrientsPath} state={originState} className="v5-nutrients-link">
              View all
            </Link>
          }
        >
          <MicroProgressGrid rows={minerals} />
        </DashboardCard>

        <DashboardCard icon={<IconScale />} title="Weight Check-in" eyebrow="Trend">
          <p className="weight-value">{latestWeight(weightHistory)}</p>
          <Sparkline label="Weight trend" points={buildWeightTrend(weightHistory)} />
        </DashboardCard>
      </div>
    </main>
  )
}

function mealLabel(mealType: string) {
  switch (mealType) {
    case 'BREAKFAST':
      return 'Breakfast'
    case 'LUNCH':
      return 'Lunch'
    case 'DINNER':
      return 'Dinner'
    case 'SNACK':
      return 'Snacks'
    default:
      return mealType
  }
}

function formatEntrySubtitle(entry: DiaryEntry): string {
  const brand = entry.brand?.trim()
  if (brand && /\d+\s*(ml|g)\b/i.test(brand)) return brand
  const amount = `${formatNumber(entry.weightG)} g`
  return brand ? `${brand} · ${amount}` : amount
}

function nutrientAmount(entry: DiaryEntry, code: string): number {
  const nutrient = entry.nutrients.find((item) => item.code === code)
  return nutrient?.amount ?? 0
}

function latestWeight(weights: WeightLog[]): string {
  if (weights.length === 0) return '—'
  const latest = [...weights].sort(
    (a, b) => new Date(b.measuredAt).getTime() - new Date(a.measuredAt).getTime(),
  )[0]
  return `${formatNumber(latest.weightKg)} kg`
}

function formatNumber(value: number): string {
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 }).format(value)
}
