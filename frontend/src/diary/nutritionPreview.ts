import type { NutrientTotalForDisplay } from './formatDay'
import type { MicronutrientKind } from './nutritionDashboard'

export interface ProductNutrientLike {
  code: string
  amountPer100g: number
  unit: string
}

export interface ServingPreview {
  weightG: number
  kcal: number | null
  proteinG: number | null
  carbsG: number | null
  fatG: number | null
  scaled: Array<{ code: string; amount: number; unit: string }>
}

/**
 * Scale real per-100g food nutrient values by the chosen weight in grams.
 * Preserves full floating-point precision until display; returns null for
 * nutrients absent from the food record (never fabricates zero).
 */
export function computeServingPreview(
  nutrients: ProductNutrientLike[],
  weightG: number,
): ServingPreview {
  const safeWeight = Number.isFinite(weightG) && weightG > 0 ? weightG : 0
  const factor = safeWeight / 100
  const byCode = new Map<string, ProductNutrientLike>()
  for (const n of nutrients) {
    if (Number.isFinite(n.amountPer100g)) {
      byCode.set(n.code, n)
    }
  }
  const scaledValue = (code: string): number | null => {
    const entry = byCode.get(code)
    if (!entry) return null
    return entry.amountPer100g * factor
  }
  const scaled = nutrients
    .filter((n) => Number.isFinite(n.amountPer100g))
    .map((n) => ({
      code: n.code,
      amount: n.amountPer100g * factor,
      unit: n.unit,
    }))

  return {
    weightG: safeWeight,
    kcal: scaledValue('energy_kcal'),
    proteinG: scaledValue('protein'),
    carbsG: scaledValue('carbohydrates'),
    fatG: scaledValue('fat'),
    scaled,
  }
}

export interface DailyNutrientRow {
  code: string
  label: string
  group: 'vitamin' | 'mineral' | 'other'
  /** Exact amount when reported; null when unavailable. */
  amount: number | null
  unit: string
  target: number | null
  /** 0..100+ percent when both amount and target are known; null otherwise. */
  percent: number | null
  /** True when the nutrient was not reported in the day's totals. */
  unavailable: boolean
  /** True when the nutrient was explicitly measured as 0. */
  isMeasuredZero: boolean
  amountLabel: string
}

const VITAMIN_LABELS: Array<[string, string]> = [
  ['vitamin_a', 'Vitamin A'],
  ['vitamin_b1', 'Vitamin B1 (Thiamin)'],
  ['vitamin_b2', 'Vitamin B2 (Riboflavin)'],
  ['vitamin_b3', 'Vitamin B3 (Niacin)'],
  ['vitamin_b5', 'Vitamin B5 (Pantothenic acid)'],
  ['vitamin_b6', 'Vitamin B6'],
  ['vitamin_b7', 'Vitamin B7 (Biotin)'],
  ['vitamin_b9', 'Vitamin B9 (Folate)'],
  ['vitamin_b12', 'Vitamin B12'],
  ['vitamin_c', 'Vitamin C'],
  ['vitamin_d', 'Vitamin D'],
  ['vitamin_e', 'Vitamin E'],
  ['vitamin_k', 'Vitamin K'],
]

const MINERAL_LABELS: Array<[string, string]> = [
  ['calcium', 'Calcium'],
  ['iron', 'Iron'],
  ['magnesium', 'Magnesium'],
  ['potassium', 'Potassium'],
  ['sodium', 'Sodium'],
  ['zinc', 'Zinc'],
  ['iodine', 'Iodine'],
  ['selenium', 'Selenium'],
  ['copper', 'Copper'],
  ['manganese', 'Manganese'],
  ['phosphorus', 'Phosphorus'],
  ['chromium', 'Chromium'],
  ['molybdenum', 'Molybdenum'],
]

const DEFAULT_UNITS = new Map<string, string>([
  ['vitamin_a', 'ug'],
  ['vitamin_b1', 'mg'],
  ['vitamin_b2', 'mg'],
  ['vitamin_b3', 'mg'],
  ['vitamin_b5', 'mg'],
  ['vitamin_b6', 'mg'],
  ['vitamin_b7', 'ug'],
  ['vitamin_b9', 'ug'],
  ['vitamin_b12', 'ug'],
  ['vitamin_c', 'mg'],
  ['vitamin_d', 'ug'],
  ['vitamin_e', 'mg'],
  ['vitamin_k', 'ug'],
  ['calcium', 'mg'],
  ['iron', 'mg'],
  ['magnesium', 'mg'],
  ['potassium', 'mg'],
  ['sodium', 'mg'],
  ['zinc', 'mg'],
  ['iodine', 'ug'],
  ['selenium', 'ug'],
  ['copper', 'mg'],
  ['manganese', 'mg'],
  ['phosphorus', 'mg'],
  ['chromium', 'ug'],
  ['molybdenum', 'ug'],
])

const MACRO_CODES = new Set(['energy_kcal', 'protein', 'carbohydrates', 'fat'])

function formatAmount(value: number): string {
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(value)
}

function humanizeCode(code: string): string {
  return code
    .replaceAll('_', ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase())
}

function buildRow(
  code: string,
  label: string,
  group: 'vitamin' | 'mineral' | 'other',
  total: NutrientTotalForDisplay | undefined,
): DailyNutrientRow {
  if (!total || typeof total.amount !== 'number' || !Number.isFinite(total.amount)) {
    const unit = total?.unit || DEFAULT_UNITS.get(code) || ''
    const target = total?.target != null && Number.isFinite(total.target) ? total.target : null
    return {
      code,
      label,
      group,
      amount: null,
      unit,
      target,
      percent: null,
      unavailable: true,
      isMeasuredZero: false,
      amountLabel: target != null ? `Unavailable · target ${formatAmount(target)} ${unit}`.trim() : 'Unavailable',
    }
  }

  const unit = total.unit || DEFAULT_UNITS.get(code) || ''
  const target = total.target != null && Number.isFinite(total.target) && total.target > 0 ? total.target : null
  const percent = target != null ? Math.round((total.amount / target) * 1000) / 10 : null
  const isMeasuredZero = total.amount === 0
  const amountLabel =
    target != null
      ? `${formatAmount(total.amount)} / ${formatAmount(target)} ${unit}`.trim()
      : `${formatAmount(total.amount)} ${unit}`.trim()

  return {
    code,
    label,
    group,
    amount: total.amount,
    unit,
    target,
    percent,
    unavailable: false,
    isMeasuredZero,
    amountLabel,
  }
}

/**
 * Build grouped vitamin / mineral rows (s15) that strictly distinguish
 * unavailable nutrients (missing/null) from explicitly measured zero values.
 */
export function buildDailyNutrientRows(
  totals: NutrientTotalForDisplay[],
  kind: MicronutrientKind,
): DailyNutrientRow[] {
  const byCode = new Map(totals.map((item) => [item.code, item]))
  const defs = kind === 'vitamin' ? VITAMIN_LABELS : MINERAL_LABELS
  return defs.map(([code, label]) => buildRow(code, label, kind, byCode.get(code)))
}

/**
 * Include any supported non-macro nutrients not covered by the default
 * vitamin/mineral lists (e.g. fiber, sugars, omega-3) so no backend nutrient
 * is silently dropped.
 */
export function buildOtherNutrientRows(totals: NutrientTotalForDisplay[]): DailyNutrientRow[] {
  const known = new Set([
    ...MACRO_CODES,
    ...VITAMIN_LABELS.map(([code]) => code),
    ...MINERAL_LABELS.map(([code]) => code),
  ])
  return totals
    .filter((item) => !known.has(item.code))
    .map((item) => buildRow(item.code, humanizeCode(item.code), 'other', item))
}
