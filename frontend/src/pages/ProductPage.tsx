import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { createDiaryEntry, fetchProductById, type MealType } from '../api/client'
import { inferMealTypeFromLocalTime, mealLookupPath, parseMealTypeParam } from '../diary/formatDay'
import { computeServingPreview } from '../diary/nutritionPreview'
import { resolveFoodThumbnail } from '../food/foodThumbnails'
import { useEffect, useState, type FormEvent } from 'react'
import NutrientSheet from '../food/NutrientSheet'
import {
  canEnterByPieces,
  defaultAmountForUnit,
  pieceEquivalentLabel,
  resolveWeightG as resolvePieceWeightG,
  type AmountUnit as PieceAmountUnit,
} from '../food/pieceEntry'
import {
  isVolumeCapable,
  resolveWeightG as resolveVolumeWeightG,
  type AmountUnit as VolumeAmountUnit,
} from '../food/volumeConversion'
import {
  IconArrowLeft,
  IconBarChart,
  IconChevronDown,
  IconChevronRight,
  IconFlame,
  IconHeartFilled,
  IconHeartOutline,
  IconMinus,
  IconPlus,
  IconUtensils,
} from '../ui/v5/v5Icons'

function formatMacro(value: number | null, unit: string): string {
  if (value == null || !Number.isFinite(value)) return '—'
  const rounded = Math.round(value * 10) / 10
  return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)} ${unit}`
}

function mealDisplayName(meal: MealType): string {
  switch (meal) {
    case 'BREAKFAST': return 'Breakfast'
    case 'LUNCH': return 'Lunch'
    case 'DINNER': return 'Dinner'
    case 'SNACK': return 'Snacks'
  }
}

export default function ProductPage() {
  const { id = '' } = useParams()
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const selectedMeal = parseMealTypeParam(searchParams.get('meal'))
  const [selectedNutrient, setSelectedNutrient] = useState<string | null>(null)
  const [amountUnit, setAmountUnit] = useState<PieceAmountUnit>('grams')
  const [volumeUnit, setVolumeUnit] = useState<VolumeAmountUnit>('g')
  const [amount, setAmount] = useState('100')
  const [mealType, setMealType] = useState<MealType>(() => selectedMeal ?? inferMealTypeFromLocalTime())
  const [entryError, setEntryError] = useState<string | null>(null)
  const [savedFav, setSavedFav] = useState(false)
  const [showNutrients, setShowNutrients] = useState(false)

  const { data, error, isLoading } = useQuery({
    queryKey: ['product', id],
    queryFn: () => fetchProductById(id),
    enabled: Boolean(id),
  })
  const addEntry = useMutation({
    mutationFn: (input: {
      productId?: string
      submissionId?: string
      weightG: number
      mealType: MealType
    }) => createDiaryEntry(input),
    onSuccess: async (created) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['diary-summary'] }),
        queryClient.invalidateQueries({ queryKey: ['diary-entries'] }),
      ])
      navigate('/diary', { state: { addedEntry: created } })
    },
  })

  const volumeCapable = isVolumeCapable(data?.densityGPerMl)
  const pieceModeAvailable = canEnterByPieces(data?.servingSizeG)
  const activePieceUnit: PieceAmountUnit = pieceModeAvailable ? amountUnit : 'grams'
  const pieceCountForLabel = activePieceUnit === 'pieces' ? Number(amount) : NaN
  const pieceHelperText =
    activePieceUnit === 'pieces' &&
    pieceModeAvailable &&
    Number.isInteger(pieceCountForLabel) &&
    pieceCountForLabel > 0
      ? pieceEquivalentLabel(pieceCountForLabel, data!.servingSizeG!)
      : null
  const volumeHelperWeightG =
    data &&
    activePieceUnit === 'grams' &&
    volumeUnit === 'ml' &&
    volumeCapable &&
    Number.isFinite(Number(amount)) &&
    Number(amount) > 0
      ? resolveVolumeWeightG(Number(amount), 'ml', data.densityGPerMl)
      : null

  const previewWeightG = (() => {
    if (!data) return 0
    const num = Number(amount)
    if (!Number.isFinite(num) || num <= 0) return 0
    if (activePieceUnit === 'pieces' && data.servingSizeG) {
      return num * data.servingSizeG
    }
    if (volumeCapable && volumeUnit === 'ml' && data.densityGPerMl) {
      return resolveVolumeWeightG(num, 'ml', data.densityGPerMl)
    }
    return num
  })()
  const preview = data ? computeServingPreview(data.nutrients, previewWeightG) : null

  useEffect(() => {
    if (!data) return
    setAmountUnit('grams')
    setVolumeUnit(isVolumeCapable(data.densityGPerMl) ? 'ml' : 'g')
    setAmount('100')
    setEntryError(null)
  }, [data?.id, data?.densityGPerMl])

  function switchPieceUnit(next: PieceAmountUnit) {
    setAmountUnit(next)
    setAmount(defaultAmountForUnit(next))
    setEntryError(null)
  }

  function stepAmount(delta: number) {
    const current = Number(amount) || 0
    const step = activePieceUnit === 'pieces' ? 1 : 10
    const next = Math.max(activePieceUnit === 'pieces' ? 1 : 10, current + delta * step)
    setAmount(String(next))
    setEntryError(null)
  }

  async function onAddToDiary(event: FormEvent) {
    event.preventDefault()
    if (!data || addEntry.isPending) return

    let weightG: number
    if (activePieceUnit === 'pieces') {
      const resolved = resolvePieceWeightG({
        unit: 'pieces',
        amount,
        gramsPerPiece: data.servingSizeG,
      })
      if (!resolved.ok) {
        setEntryError(resolved.error)
        return
      }
      weightG = resolved.weightG
    } else if (volumeCapable && volumeUnit === 'ml') {
      const parsedAmount = Number(amount)
      if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
        setEntryError('Enter a positive amount.')
        return
      }
      weightG = resolveVolumeWeightG(parsedAmount, 'ml', data.densityGPerMl)
    } else {
      const resolved = resolvePieceWeightG({
        unit: 'grams',
        amount,
        gramsPerPiece: data.servingSizeG,
      })
      if (!resolved.ok) {
        setEntryError(resolved.error)
        return
      }
      weightG = resolved.weightG
    }

    setEntryError(null)
    if (data.submissionId || data.source === 'PENDING_SUBMISSION') {
      addEntry.mutate({
        submissionId: data.submissionId ?? data.id,
        weightG,
        mealType,
      })
    } else {
      addEntry.mutate({ productId: data.id, weightG, mealType })
    }
  }

  const backTo = selectedMeal ? mealLookupPath(selectedMeal) : '/lookup'
  const kcalPer100 = data?.nutrients.find((n) => n.code === 'energy_kcal')?.amountPer100g
  const thumb = data ? resolveFoodThumbnail(data.name, data.imageUrl) : null
  const amountAriaLabel =
    activePieceUnit === 'pieces'
      ? 'Amount (pieces)'
      : volumeCapable
        ? 'Amount'
        : 'Amount (g)'

  return (
    <main className="v5-product-page v5-domain-nutrition">
      <header className="v5-nutrition-detail-header">
        <Link to={backTo} className="v5-circle-btn" aria-label="Back to lookup">
          <IconArrowLeft />
        </Link>
        <h1 className="v5-nutrition-detail-title">Food details</h1>
        <button
          type="button"
          className="v5-circle-btn"
          aria-label={savedFav ? 'Remove favourite' : 'Save favourite'}
          aria-pressed={savedFav}
          onClick={() => setSavedFav((v) => !v)}
        >
          {savedFav ? <IconHeartFilled /> : <IconHeartOutline />}
        </button>
      </header>

      {isLoading && <p style={{ textAlign: 'center', paddingTop: 24 }}>Loading product…</p>}
      {error && <p className="error">{(error as Error).message}</p>}

      {data && (
        <form id="product-add-form" noValidate onSubmit={onAddToDiary}>
          <section className="v5-product-hero">
            {thumb ? (
              <img className="v5-product-photo" src={thumb} alt={data.name} />
            ) : (
              <div className="v5-product-photo v5-product-photo--placeholder" aria-hidden="true">
                <IconUtensils />
              </div>
            )}
            <h2 className="v5-product-title">{data.name}</h2>
            <p className="v5-product-subtitle">
              {[
                data.brand || null,
                kcalPer100 != null ? `${Math.round(kcalPer100)} kcal per 100 g` : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
            {data.source === 'PENDING_SUBMISSION' && (
              <p className="product-meta" style={{ marginTop: 4 }}>
                Awaiting review — visible only to you until approved.
              </p>
            )}
          </section>

          <section className="v5-product-card">
            <p className="v5-product-amount-label">Amount</p>
            <div className="v5-product-stepper-row">
              <button
                type="button"
                className="v5-stepper-circle"
                aria-label="Decrease amount"
                onClick={() => stepAmount(-1)}
              >
                <IconMinus />
              </button>
              <input
                id="diary-amount"
                className="v5-product-amount-input"
                aria-label={amountAriaLabel}
                inputMode={activePieceUnit === 'pieces' ? 'numeric' : 'decimal'}
                min="1"
                step="any"
                type="number"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
              <button
                type="button"
                className="v5-stepper-circle"
                aria-label="Increase amount"
                onClick={() => stepAmount(1)}
              >
                <IconPlus />
              </button>

              {activePieceUnit === 'grams' && volumeCapable ? (
                <div className="v5-product-unit-pill">
                  <select
                    id="diary-unit"
                    aria-label="Unit"
                    value={volumeUnit}
                    onChange={(e) => setVolumeUnit(e.target.value as VolumeAmountUnit)}
                  >
                    <option value="g">Grams (g)</option>
                    <option value="ml">ml</option>
                  </select>
                  <IconChevronDown />
                </div>
              ) : (
                <div className="v5-product-unit-pill">
                  <span>{activePieceUnit === 'pieces' ? 'Pieces' : 'Grams (g)'}</span>
                  <IconChevronDown />
                </div>
              )}
            </div>

            {pieceHelperText && (
              <p className="product-meta" style={{ textAlign: 'center', margin: '8px 0 0' }}>
                {pieceHelperText}
              </p>
            )}
            {volumeHelperWeightG !== null && (
              <p className="product-meta" style={{ textAlign: 'center', margin: '8px 0 0' }}>
                ≈ {volumeHelperWeightG} g at {data.densityGPerMl} g/ml
              </p>
            )}

            <div className="v5-product-meal-row">
              <label className="v5-product-meal-label" htmlFor="diary-meal">
                <IconUtensils />
                Meal
              </label>
              <div className="v5-product-meal-select-wrap">
                <select
                  id="diary-meal"
                  value={mealType}
                  onChange={(e) => setMealType(e.target.value as MealType)}
                >
                  <option value="BREAKFAST">Breakfast</option>
                  <option value="LUNCH">Lunch</option>
                  <option value="DINNER">Dinner</option>
                  <option value="SNACK">Snacks</option>
                </select>
                <IconChevronDown />
              </div>
            </div>
          </section>

          {preview && preview.weightG > 0 && (
            <section
              className="v5-product-card"
              aria-live="polite"
              data-testid="serving-preview"
            >
              <div className="v5-product-energy-head">
                <span className="v5-product-energy-label">
                  <IconFlame />
                  Energy
                </span>
                <strong className="v5-product-energy-value" data-testid="serving-preview-kcal">
                  {preview.kcal != null ? `${Math.round(preview.kcal)} kcal` : '—'}
                </strong>
              </div>
              <div className="v5-product-macros-grid">
                <div className="v5-product-macro-col">
                  <span>
                    <span className="v5-macro-dot v5-macro-dot--protein" aria-hidden="true" />
                    Protein
                  </span>
                  <strong>{formatMacro(preview.proteinG, 'g')}</strong>
                </div>
                <div className="v5-product-macro-col">
                  <span>
                    <span className="v5-macro-dot v5-macro-dot--carbs" aria-hidden="true" />
                    Carbs
                  </span>
                  <strong>{formatMacro(preview.carbsG, 'g')}</strong>
                </div>
                <div className="v5-product-macro-col">
                  <span>
                    <span className="v5-macro-dot v5-macro-dot--fat" aria-hidden="true" />
                    Fat
                  </span>
                  <strong>{formatMacro(preview.fatG, 'g')}</strong>
                </div>
              </div>
            </section>
          )}

          {(entryError || addEntry.error) && (
            <p className="error" role="alert">
              {entryError ?? (addEntry.error as Error).message}
            </p>
          )}

          <button
            type="button"
            className="v5-product-micro-link"
            aria-expanded={showNutrients}
            onClick={() => setShowNutrients((v) => !v)}
          >
            <span className="v5-product-micro-link-left">
              <IconBarChart />
              Vitamins &amp; minerals
            </span>
            <IconChevronRight />
          </button>

          {pieceModeAvailable && (
            <div className="unit-toggle" role="group" aria-label="Amount unit" style={{ marginBottom: 12 }}>
              <button
                aria-pressed={activePieceUnit === 'grams'}
                className={activePieceUnit === 'grams' ? 'unit-toggle-btn active' : 'unit-toggle-btn'}
                onClick={() => switchPieceUnit('grams')}
                type="button"
              >
                Grams
              </button>
              <button
                aria-pressed={activePieceUnit === 'pieces'}
                className={activePieceUnit === 'pieces' ? 'unit-toggle-btn active' : 'unit-toggle-btn'}
                onClick={() => switchPieceUnit('pieces')}
                type="button"
              >
                Pieces
              </button>
            </div>
          )}

          {showNutrients && (
            <section className="v5-product-extras">
              <h3 style={{ marginTop: 0 }}>Nutrition per 100 g</h3>
              <p className="product-meta">Tap a nutrient for what it does in the body.</p>
              <ul className="nutrient-list">
                {data.nutrients.map((n) => (
                  <li key={n.code}>
                    <button
                      type="button"
                      className="nutrient-row"
                      onClick={() => setSelectedNutrient(n.code)}
                    >
                      <span>
                        {n.estimated ? '≈ ' : ''}
                        {n.code.replaceAll('_', ' ')}
                      </span>
                      <span>
                        {n.amountPer100g} {n.unit}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              {data.nutrients.some((n) => n.estimated) && (
                <p className="product-meta">
                  ≈ estimated from USDA FoodData Central generic data
                </p>
              )}
              {data.ingredientsText && (
                <>
                  <h3>Ingredients</h3>
                  <p>{data.ingredientsText}</p>
                </>
              )}
              <p className="attribution">
                Data source: {data.source === 'OFF' ? 'Open Food Facts' : data.source}. Not medical
                advice.
              </p>
            </section>
          )}

          {/* Fixed bottom primary CTA */}
          <div className="v5-fixed-cta-bar v5-fixed-cta-bar--nutrition">
            <div className="v5-fixed-cta-inner">
              <button
                type="submit"
                form="product-add-form"
                className="v5-primary-btn v5-primary-btn--nutrition"
                disabled={addEntry.isPending}
              >
                <IconPlus />
                {addEntry.isPending
                  ? 'Adding…'
                  : `Add to ${mealDisplayName(mealType).toLowerCase()}`}
              </button>
            </div>
          </div>
        </form>
      )}

      {selectedNutrient && (
        <NutrientSheet code={selectedNutrient} onClose={() => setSelectedNutrient(null)} />
      )}
    </main>
  )
}
