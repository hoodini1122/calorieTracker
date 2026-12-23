import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import {
  createDiaryEntry,
  fetchFrequentProducts,
  fetchProductByBarcode,
  searchProducts,
  type FrequentProduct,
  type MealType,
  type Product,
} from '../api/client'
import { isValidBarcode, sanitizeBarcodeInput } from '../food/barcode'
import { resolveFoodThumbnail } from '../food/foodThumbnails'
import { parseMealTypeParam, productPathWithMeal } from '../diary/formatDay'
import {
  isNativeBarcodeScanAvailable,
  scanBarcodeNative,
} from '../platform/barcodeScan'
import {
  IconArrowLeft,
  IconChevronDown,
  IconChevronRight,
  IconPlus,
  IconScanBarcode,
  IconSearch,
  IconUtensils,
  IconX,
} from '../ui/v5/v5Icons'

type Mode = 'barcode' | 'search'
type ListTab = 'recent' | 'favourites' | 'mine'

const MEAL_OPTIONS: Array<{ value: MealType; label: string }> = [
  { value: 'BREAKFAST', label: 'Breakfast' },
  { value: 'LUNCH', label: 'Lunch' },
  { value: 'DINNER', label: 'Dinner' },
  { value: 'SNACK', label: 'Snacks' },
]

type BarcodeDetectorLike = {
  detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue: string }>>
}

function nevoPathWithMeal(nevoCode: string, mealType: ReturnType<typeof parseMealTypeParam>): string {
  const path = `/nevo/${encodeURIComponent(nevoCode)}`
  return mealType ? `${path}?meal=${mealType}` : path
}

function resultPath(item: Product, mealType: ReturnType<typeof parseMealTypeParam>): string {
  if (item.source === 'NEVO' && item.nevoCode) {
    return nevoPathWithMeal(item.nevoCode, mealType)
  }
  return productPathWithMeal(item.id, mealType)
}

function resultKcalPer100g(item: Product): number | null {
  const kcal = item.nutrients.find((n) => n.code === 'energy_kcal')
  return kcal && Number.isFinite(kcal.amountPer100g) ? Math.round(kcal.amountPer100g) : null
}

function resultSubtitle(item: Product): string {
  if (item.source === 'NEVO') {
    return ['NEVO', item.foodGroup].filter(Boolean).join(' · ')
  }
  const bits = [item.brand || (item.source === 'PENDING_SUBMISSION' ? 'Awaiting review' : null)]
  if (item.quantityLabel) bits.push(item.quantityLabel)
  else bits.push('100 g')
  return bits.filter(Boolean).join(' · ')
}

function frequentSubtitle(item: FrequentProduct): string {
  const brand = item.brand?.trim()
  if (brand && /\d+\s*(ml|g)\b/i.test(brand)) return brand
  if (brand && /^(1\s|½\s|\d+\s*(bowl|cup|medium|pot|slice|avocado))/i.test(brand)) {
    return `${brand} · ${item.usualWeightG} g`
  }
  return `${item.usualWeightG} g`
}

function frequentKcal(item: FrequentProduct): number | null {
  const raw = (item as FrequentProduct & { kcal?: number }).kcal
  return typeof raw === 'number' && Number.isFinite(raw) ? Math.round(raw) : null
}

declare global {
  interface Window {
    BarcodeDetector?: new (options?: { formats?: string[] }) => BarcodeDetectorLike
  }
}

export default function LookupPage() {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const mealType = parseMealTypeParam(searchParams.get('meal'))
  const activeMeal: MealType = mealType ?? 'SNACK'
  const initialMode: Mode = searchParams.get('mode') === 'search' ? 'search' : 'barcode'
  const [mode, setMode] = useState<Mode>(initialMode)
  const [listTab, setListTab] = useState<ListTab>('recent')
  const [barcode, setBarcode] = useState('')
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Product[]>([])
  const [brandFilter, setBrandFilter] = useState<'all' | 'branded' | 'plain'>('all')
  const [error, setError] = useState<string | null>(null)
  const [scanNotice, setScanNotice] = useState<string | null>(null)
  const [barcodeNotFound, setBarcodeNotFound] = useState(false)
  const [busy, setBusy] = useState(false)
  const [scanning, setScanning] = useState(false)
  const [webScanSupported, setWebScanSupported] = useState(false)
  const [nativeScanSupported, setNativeScanSupported] = useState(false)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const rafRef = useRef<number | null>(null)
  const barcodeInputRef = useRef<HTMLInputElement | null>(null)

  const frequentQuery = useQuery({
    queryKey: ['diary', 'frequent'],
    queryFn: () => fetchFrequentProducts(),
    retry: false,
  })

  const quickAdd = useMutation({
    mutationFn: (item: FrequentProduct) => {
      const targetMeal = mealType ?? item.lastMealType
      if (item.productId) {
        return createDiaryEntry({
          productId: item.productId,
          weightG: item.usualWeightG,
          mealType: targetMeal,
        })
      }
      if (item.submissionId) {
        return createDiaryEntry({
          submissionId: item.submissionId,
          weightG: item.usualWeightG,
          mealType: targetMeal,
        })
      }
      return Promise.reject(new Error('Frequent item is missing product identity'))
    },
    onSuccess: (created) => navigate('/diary', { state: { addedEntry: created } }),
  })

  useEffect(() => {
    setWebScanSupported(typeof window !== 'undefined' && typeof window.BarcodeDetector === 'function')
    void isNativeBarcodeScanAvailable().then(setNativeScanSupported)
    return () => stopScan()
  }, [])

  useEffect(() => {
    if (mode !== 'barcode') stopScan()
  }, [mode])

  function selectMeal(nextMeal: MealType) {
    const next = new URLSearchParams(searchParams)
    next.set('meal', nextMeal)
    setSearchParams(next, { replace: true })
  }

  function switchMode(nextMode: Mode) {
    setMode(nextMode)
    setError(null)
    setScanNotice(null)
    setBarcodeNotFound(false)
  }

  async function lookup(raw: string) {
    const cleaned = sanitizeBarcodeInput(raw)
    if (!isValidBarcode(cleaned)) {
      setError('Enter an 8–14 digit barcode.')
      setBarcodeNotFound(false)
      return
    }
    setBusy(true)
    setError(null)
    setScanNotice(null)
    setBarcodeNotFound(false)
    try {
      const product = await fetchProductByBarcode(cleaned)
      navigate(productPathWithMeal(product.id, mealType))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lookup failed')
      setBarcodeNotFound(true)
    } finally {
      setBusy(false)
    }
  }

  async function onBarcodeSubmit(event: React.FormEvent) {
    event.preventDefault()
    await lookup(barcode)
  }

  async function runSearch(rawQuery: string) {
    const q = rawQuery.trim()
    if (q.length < 2) {
      setError('Enter at least 2 characters to search.')
      return
    }
    setMode('search')
    setBusy(true)
    setError(null)
    try {
      const response = await searchProducts(q)
      setResults(response.items)
      if (response.items.length === 0) {
        setError('No products found. Try another name or add your own.')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Search failed')
    } finally {
      setBusy(false)
    }
  }

  async function onSearchSubmit(event: React.FormEvent) {
    event.preventDefault()
    await runSearch(query)
  }

  async function startNativeScan() {
    setError(null)
    setScanNotice(null)
    setBarcodeNotFound(false)
    setBusy(true)
    try {
      const raw = await scanBarcodeNative()
      if (!raw) {
        setScanNotice('Scan cancelled. Search by name or enter a barcode instead.')
        return
      }
      setBarcode(sanitizeBarcodeInput(raw))
      await lookup(raw)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Native scan failed')
    } finally {
      setBusy(false)
    }
  }

  async function startWebScan() {
    setError(null)
    setScanNotice(null)
    setBarcodeNotFound(false)
    if (!window.BarcodeDetector) {
      barcodeInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      barcodeInputRef.current?.focus()
      setScanNotice('Live scanning is not supported in this browser. Enter a barcode below.')
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      })
      streamRef.current = stream
      setScanning(true)
      const video = videoRef.current
      if (video) {
        video.srcObject = stream
        await video.play()
      }
      const detector = new window.BarcodeDetector({
        formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128'],
      })
      const tick = async () => {
        if (!videoRef.current || videoRef.current.readyState < 2) {
          rafRef.current = requestAnimationFrame(() => void tick())
          return
        }
        try {
          const codes = await detector.detect(videoRef.current)
          const raw = codes[0]?.rawValue
          if (raw) {
            stopScan()
            setBarcode(sanitizeBarcodeInput(raw))
            await lookup(raw)
            return
          }
        } catch {
          // keep scanning
        }
        rafRef.current = requestAnimationFrame(() => void tick())
      }
      void tick()
    } catch {
      setError('Camera permission denied or unavailable. Search by name instead.')
      stopScan()
    }
  }

  function stopScan() {
    if (rafRef.current != null) {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
    streamRef.current?.getTracks().forEach((track) => track.stop())
    streamRef.current = null
    if (videoRef.current) videoRef.current.srcObject = null
    setScanning(false)
  }

  function triggerScan() {
    if (nativeScanSupported) {
      void startNativeScan()
    } else if (webScanSupported) {
      void startWebScan()
    } else {
      switchMode('barcode')
      barcodeInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      barcodeInputRef.current?.focus()
    }
  }

  const frequentItems = frequentQuery.data ?? []
  const filteredResults = results.filter((item) => {
    if (brandFilter === 'branded') return Boolean(item.brand)
    if (brandFilter === 'plain') return !item.brand
    return true
  })

  const matchingRecent =
    query.trim().length > 0
      ? frequentItems.find((item) =>
          item.productName.toLowerCase().includes(query.trim().toLowerCase()),
        ) ?? null
      : null

  return (
    <main className="v5-lookup-page v5-domain-nutrition">
      {mode === 'search' ? (
        /* ============================
           s58 FOOD SEARCH
           ============================ */
        <>
          <header className="v5-nutrition-detail-header">
            <button
              type="button"
              className="v5-circle-btn"
              aria-label="Back to add food"
              onClick={() => switchMode('barcode')}
            >
              <IconArrowLeft />
            </button>
            <h1 className="v5-nutrition-detail-title">Food search</h1>
            <button
              type="button"
              className="v5-circle-btn"
              aria-label="Scan barcode"
              onClick={triggerScan}
            >
              <IconScanBarcode />
            </button>
          </header>

          <form
            className="v5-lookup-search-form is-focused"
            onSubmit={(e) => void onSearchSubmit(e)}
          >
            <IconSearch />
            <input
              id="search-q"
              name="q"
              className="v5-lookup-search-input"
              aria-label="Product name"
              autoComplete="off"
              placeholder="Search by name or brand"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query.length > 0 && (
              <button
                type="button"
                className="v5-lookup-clear-btn"
                aria-label="Clear search"
                onClick={() => {
                  setQuery('')
                  setResults([])
                  setError(null)
                }}
              >
                <IconX />
              </button>
            )}
          </form>

          <div className="v5-lookup-filter-chips" role="group" aria-label="Search filters">
            <button
              type="button"
              className={`v5-lookup-chip ${brandFilter === 'all' ? 'is-active' : ''}`.trim()}
              onClick={() => setBrandFilter('all')}
            >
              All foods
              <IconChevronDown />
            </button>
            <button
              type="button"
              className={`v5-lookup-chip ${brandFilter === 'branded' ? 'is-active' : ''}`.trim()}
              onClick={() => setBrandFilter(brandFilter === 'branded' ? 'all' : 'branded')}
            >
              Brand
              <IconChevronDown />
            </button>
            <button
              type="button"
              className={`v5-lookup-chip ${brandFilter === 'plain' ? 'is-active' : ''}`.trim()}
              onClick={() => setBrandFilter(brandFilter === 'plain' ? 'all' : 'plain')}
            >
              Serving
              <IconChevronDown />
            </button>
          </div>

          {matchingRecent && (
            <section aria-label="Recently logged">
              <div className="v5-lookup-section-head">
                <h2>Recently logged</h2>
              </div>
              <div className="v5-lookup-list-card v5-lookup-list-card--single">
                <div className="v5-food-row">
                  {(() => {
                    const thumb = resolveFoodThumbnail(matchingRecent.productName, matchingRecent.imageUrl)
                    return thumb ? (
                      <img className="v5-food-thumb" src={thumb} alt="" />
                    ) : (
                      <span className="v5-food-thumb v5-food-thumb--placeholder" aria-hidden="true">
                        <IconUtensils />
                      </span>
                    )
                  })()}
                  <div className="v5-food-copy">
                    <Link
                      className="v5-food-name"
                      style={{ textDecoration: 'none' }}
                      to={productPathWithMeal(
                        matchingRecent.productId ?? matchingRecent.submissionId ?? '',
                        mealType ?? matchingRecent.lastMealType,
                      )}
                    >
                      {matchingRecent.productName}
                    </Link>
                    <span className="v5-food-sub">
                      {matchingRecent.usualWeightG} g
                      {frequentKcal(matchingRecent) != null
                        ? ` · ${frequentKcal(matchingRecent)} kcal`
                        : ''}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="v5-meal-add-btn v5-meal-add-btn--solid"
                    aria-label={`Add ${matchingRecent.productName}, ${matchingRecent.usualWeightG} grams`}
                    disabled={quickAdd.isPending}
                    onClick={() => quickAdd.mutate(matchingRecent)}
                  >
                    <IconPlus />
                  </button>
                </div>
              </div>
            </section>
          )}

          <section aria-label="Search results">
            <div className="v5-lookup-section-head">
              <h2>Search results</h2>
              {filteredResults.length > 0 && (
                <span>
                  {filteredResults.length} {filteredResults.length === 1 ? 'food' : 'foods'}
                </span>
              )}
            </div>

            {filteredResults.length > 0 ? (
              <div className="v5-lookup-list-card">
                <ul className="v5-food-list v5-search-results-list">
                  {filteredResults.map((item) => {
                    const thumb = resolveFoodThumbnail(item.name, item.imageUrl)
                    const kcal = resultKcalPer100g(item)
                    return (
                      <li key={`${item.source}-${item.id}`}>
                        <Link className="v5-food-row" to={resultPath(item, mealType)}>
                          {thumb ? (
                            <img className="v5-food-thumb" src={thumb} alt="" />
                          ) : (
                            <span className="v5-food-thumb v5-food-thumb--placeholder" aria-hidden="true">
                              <IconUtensils />
                            </span>
                          )}
                          <div className="v5-food-copy">
                            <span className="v5-food-name">{item.name}</span>
                            <span className="v5-food-sub">{resultSubtitle(item)}</span>
                          </div>
                          {kcal != null && (
                            <span className="v5-food-kcal">
                              <strong>{kcal}</strong> kcal
                            </span>
                          )}
                          <IconChevronRight className="v5-lookup-row-chevron" />
                        </Link>
                      </li>
                    )
                  })}
                </ul>
              </div>
            ) : (
              <p className="v5-meal-empty" style={{ paddingLeft: 4 }}>
                {busy ? 'Searching…' : 'Type a food name above and press Enter to search.'}
              </p>
            )}
          </section>
        </>
      ) : (
        /* ============================
           s13 ADD FOOD
           ============================ */
        <>
          <header className="v5-nutrition-detail-header">
            <Link to="/diary" className="v5-circle-btn" aria-label="Close add food">
              <IconX />
            </Link>
            <h1 className="v5-nutrition-detail-title">Add food</h1>
            <div className="v5-nutrition-meal-pill-select">
              <select
                aria-label="Destination meal"
                value={activeMeal}
                onChange={(e) => selectMeal(e.target.value as MealType)}
              >
                {MEAL_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <IconChevronDown />
            </div>
          </header>

          <form
            className="v5-lookup-search-form"
            onSubmit={(e) => {
              e.preventDefault()
              if (query.trim().length >= 2) {
                void runSearch(query)
              } else {
                switchMode('search')
              }
            }}
          >
            <IconSearch />
            <input
              type="text"
              className="v5-lookup-search-input"
              aria-label="Search by name or brand"
              placeholder="Search by name or brand"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </form>

          <button
            type="button"
            className="v5-scan-barcode-card"
            disabled={busy}
            onClick={triggerScan}
          >
            <span className="v5-scan-barcode-icon" aria-hidden="true">
              <IconScanBarcode />
            </span>
            <span className="v5-scan-barcode-copy">
              <strong>Scan barcode</strong>
              <span>Use your camera to find a food</span>
            </span>
            <IconChevronRight />
          </button>

          <div
            className="v5-segment v5-segment--nutrition"
            role="tablist"
            aria-label="Food list"
          >
            {[
              { id: 'recent' as const, label: 'Recent' },
              { id: 'favourites' as const, label: 'Favourites' },
              { id: 'mine' as const, label: 'My foods' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={listTab === tab.id}
                className={`v5-segment-btn ${listTab === tab.id ? 'is-selected' : ''}`.trim()}
                onClick={() => setListTab(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="v5-lookup-list-head v5-lookup-list-head--grid">
            <span className="v5-lookup-list-head-food">Food</span>
            <span className="v5-lookup-list-head-kcal">kcal</span>
            <span aria-hidden="true" />
          </div>

          {frequentQuery.isLoading ? (
            <div className="v5-lookup-list-card">
              <p className="v5-meal-empty" style={{ padding: '14px 0' }}>Loading foods…</p>
            </div>
          ) : frequentQuery.isError ? (
            <div className="v5-lookup-list-card">
              <p className="v5-meal-empty" style={{ padding: '14px 0' }}>
                Couldn’t load recent foods.{' '}
                <button
                  type="button"
                  className="frequent-foods-retry"
                  onClick={() => void frequentQuery.refetch()}
                >
                  Retry
                </button>
              </p>
            </div>
          ) : listTab !== 'recent' ? (
            <div className="v5-lookup-list-card">
              <p className="v5-meal-empty" style={{ padding: '14px 0' }}>
                {listTab === 'favourites' ? 'No favourites saved yet.' : 'No custom foods added yet.'}
              </p>
            </div>
          ) : frequentItems.length === 0 ? (
            <div className="v5-lookup-list-card">
              <p className="v5-meal-empty" style={{ padding: '14px 0' }}>
                No recently logged foods yet. Search or scan a barcode to get started.
              </p>
            </div>
          ) : (
            <div className="v5-lookup-list-card">
              <ul className="v5-food-list">
                {frequentItems.map((item) => {
                  const thumb = resolveFoodThumbnail(item.productName, item.imageUrl)
                  const kcal = frequentKcal(item)
                  const id = item.productId ?? item.submissionId
                  const targetMeal = mealType ?? item.lastMealType
                  return (
                    <li key={id ?? item.productName}>
                      <div className="v5-food-row v5-lookup-recent-row">
                        {thumb ? (
                          <img className="v5-food-thumb" src={thumb} alt="" />
                        ) : (
                          <span className="v5-food-thumb v5-food-thumb--placeholder" aria-hidden="true">
                            <IconUtensils />
                          </span>
                        )}
                        <div className="v5-food-copy">
                          {id ? (
                            <Link
                              className="v5-food-name"
                              style={{ textDecoration: 'none' }}
                              to={productPathWithMeal(id, targetMeal)}
                            >
                              {item.productName}
                            </Link>
                          ) : (
                            <span className="v5-food-name">{item.productName}</span>
                          )}
                          <span className="v5-food-sub">{frequentSubtitle(item)}</span>
                        </div>
                        {kcal != null && (
                          <span className="v5-food-kcal">
                            <strong>{kcal}</strong>
                          </span>
                        )}
                        <button
                          type="button"
                          className="v5-meal-add-btn"
                          aria-label={`Add ${item.productName}, ${item.usualWeightG} grams`}
                          disabled={quickAdd.isPending}
                          onClick={() => quickAdd.mutate(item)}
                        >
                          <IconPlus />
                        </button>
                      </div>
                    </li>
                  )
                })}
              </ul>
            </div>
          )}

          {/* Below the fold: manual barcode entry & add your own (preserves real flows) */}
          <div className="v5-lookup-extras">
            <form className="lookup-form" onSubmit={(e) => void onBarcodeSubmit(e)}>
              <label htmlFor="barcode">Manual barcode</label>
              <input
                ref={barcodeInputRef}
                id="barcode"
                name="barcode"
                inputMode="numeric"
                autoComplete="off"
                placeholder="e.g. 3017620422003"
                value={barcode}
                onChange={(e) => setBarcode(sanitizeBarcodeInput(e.target.value))}
              />
              <div className="cta-row" style={{ justifyContent: 'flex-start' }}>
                <button className="btn btn-primary" type="submit" disabled={busy}>
                  {busy ? 'Looking up…' : 'Find product'}
                </button>
                {scanning && (
                  <button className="btn btn-secondary" type="button" onClick={stopScan}>
                    Stop camera
                  </button>
                )}
              </div>
            </form>

            {!nativeScanSupported && (
              <div className={`scanner-frame ${scanning ? 'is-active' : ''}`}>
                <video ref={videoRef} muted playsInline className="scanner-video" />
                {!scanning && (
                  <p className="scanner-hint">
                    {webScanSupported
                      ? 'Camera preview appears here when scanning.'
                      : 'This browser has no BarcodeDetector — use manual entry.'}
                  </p>
                )}
              </div>
            )}

            <p className="attribution" style={{ margin: 0 }}>
              Missing a food? <Link to="/submit-product">Add your own</Link> · Product data from{' '}
              <a href="https://world.openfoodfacts.org" target="_blank" rel="noreferrer">
                Open Food Facts
              </a>
              .
            </p>
          </div>
        </>
      )}

      {scanNotice && (
        <p className="product-meta" role="status" style={{ marginTop: 12 }}>
          {scanNotice}
        </p>
      )}
      {error && (
        <div role="alert" style={{ marginTop: 12 }}>
          <p className="error">{error}</p>
          {(barcodeNotFound || mode === 'barcode') && (
            <button
              type="button"
              className="btn btn-secondary btn-compact"
              onClick={() => switchMode('search')}
            >
              Search by name instead
            </button>
          )}
        </div>
      )}
    </main>
  )
}
