import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as client from '../api/client'
import * as barcodeScan from '../platform/barcodeScan'
import { THEME_STORAGE_KEY, ThemeProvider } from '../theme/theme'
import DashboardPage from './DashboardPage'
import DiaryPage from './DiaryPage'
import DailyNutrientsPage from './DailyNutrientsPage'
import LookupPage from './LookupPage'
import ProductPage from './ProductPage'
import { formatLocalDate, shiftLocalDate } from '../diary/formatDay'

vi.mock('../platform/barcodeScan', () => ({
  isNativeBarcodeScanAvailable: vi.fn(async () => true),
  scanBarcodeNative: vi.fn(async () => null),
}))

vi.mock('../health/useHealthAccess', () => ({
  useHealthAccess: () => ({ data: undefined }),
  typeAccessState: () => 'unavailable',
}))

// Synthetic fixtures aligned to spec/fixtures.json nutrition block (never used in production)
const GREEK_YOGURT: client.Product = {
  id: 'prod-greek-yogurt',
  submissionId: null,
  barcode: '8712345678901',
  source: 'OFF',
  name: 'Greek yogurt',
  brand: 'Dairy Co',
  quantityLabel: '500 g',
  servingSizeG: null,
  densityGPerMl: null,
  imageUrl: null,
  nutriScore: 'A',
  ingredientsText: null,
  allergenTags: [],
  offLastSyncedAt: null,
  nutrients: [
    { code: 'energy_kcal', amountPer100g: 80, unit: 'kcal', estimated: false },
    { code: 'protein', amountPer100g: 10, unit: 'g', estimated: false },
    { code: 'carbohydrates', amountPer100g: 4, unit: 'g', estimated: false },
    { code: 'fat', amountPer100g: 2.6667, unit: 'g', estimated: false },
  ],
}

const BASE_ENTRIES: client.DiaryEntry[] = [
  {
    id: 'e-bowl',
    productId: 'p-bowl',
    submissionId: null,
    productName: 'Yogurt & berry bowl',
    brand: null,
    weightG: 320,
    mealType: 'BREAKFAST',
    consumedAt: '2026-12-22T08:00:00Z',
    createdAt: '2026-12-22T08:00:00Z',
    nutrients: [{ code: 'energy_kcal', amount: 384, amountPer100g: 120, unit: 'kcal' }],
  },
  {
    id: 'e-latte',
    productId: 'p-latte',
    submissionId: null,
    productName: 'Latte',
    brand: null,
    weightG: 250,
    mealType: 'BREAKFAST',
    consumedAt: '2026-12-22T08:15:00Z',
    createdAt: '2026-12-22T08:15:00Z',
    nutrients: [{ code: 'energy_kcal', amount: 130, amountPer100g: 52, unit: 'kcal' }],
  },
  {
    id: 'e-salad',
    productId: 'p-salad',
    submissionId: null,
    productName: 'Chicken avocado salad',
    brand: null,
    weightG: 420,
    mealType: 'LUNCH',
    consumedAt: '2026-12-22T12:30:00Z',
    createdAt: '2026-12-22T12:30:00Z',
    nutrients: [{ code: 'energy_kcal', amount: 615, amountPer100g: 146.4, unit: 'kcal' }],
  },
  {
    id: 'e-banana',
    productId: 'p-banana',
    submissionId: null,
    productName: 'Banana',
    brand: null,
    weightG: 118,
    mealType: 'SNACK',
    consumedAt: '2026-12-22T15:00:00Z',
    createdAt: '2026-12-22T15:00:00Z',
    nutrients: [{ code: 'energy_kcal', amount: 105, amountPer100g: 89, unit: 'kcal' }],
  },
]

const ADDED_YOGURT_ENTRY: client.DiaryEntry = {
  id: 'e-new-yogurt',
  productId: GREEK_YOGURT.id,
  submissionId: null,
  productName: GREEK_YOGURT.name,
  brand: GREEK_YOGURT.brand,
  weightG: 150,
  mealType: 'SNACK',
  consumedAt: '2026-12-22T16:00:00Z',
  createdAt: '2026-12-22T16:00:00Z',
  nutrients: [
    { code: 'energy_kcal', amount: 120, amountPer100g: 80, unit: 'kcal' },
    { code: 'protein', amount: 15, amountPer100g: 10, unit: 'g' },
    { code: 'carbohydrates', amount: 6, amountPer100g: 4, unit: 'g' },
    { code: 'fat', amount: 4, amountPer100g: 2.6667, unit: 'g' },
  ],
}

function makeSummary(date: string, withAdded: boolean): client.DaySummary {
  return {
    date,
    totals: [
      { code: 'energy_kcal', amount: withAdded ? 1354 : 1234, unit: 'kcal', target: 2200 },
      { code: 'protein', amount: withAdded ? 104 : 89, unit: 'g', target: 140 },
      { code: 'carbohydrates', amount: withAdded ? 140 : 134, unit: 'g', target: 260 },
      { code: 'fat', amount: withAdded ? 42 : 38, unit: 'g', target: 67 },
    ],
    water: { amountMl: 1200, targetMl: 2500 },
  }
}

function renderFlow(initialPath: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <ThemeProvider>
        <MemoryRouter initialEntries={[initialPath]}>
          <Routes>
            <Route path="/today" element={<DashboardPage />} />
            <Route path="/diary" element={<DiaryPage />} />
            <Route path="/lookup" element={<LookupPage />} />
            <Route path="/products/:id" element={<ProductPage />} />
            <Route path="/nutrition/nutrients" element={<DailyNutrientsPage />} />
          </Routes>
        </MemoryRouter>
      </ThemeProvider>
    </QueryClientProvider>,
  )
}

describe.each(['day', 'dark'] as const)('Nutrition acceptance checks (N1–N3) [%s theme]', (theme) => {
  beforeEach(() => {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme)
    vi.useFakeTimers({ shouldAdvanceTime: true })
    vi.setSystemTime(new Date(2026, 11, 22, 12, 0, 0))
    vi.spyOn(client, 'fetchGoals').mockResolvedValue([])
    vi.spyOn(client, 'fetchWater').mockResolvedValue([])
    vi.spyOn(client, 'fetchWeightHistory').mockResolvedValue([])
    vi.spyOn(client, 'fetchFrequentProducts').mockResolvedValue([])
    vi.spyOn(client, 'fetchMe').mockResolvedValue({
      id: 'u1',
      email: 'alex@example.com',
      displayName: 'Alex',
      avatarUrl: null,
      role: 'USER',
      sex: null,
      birthDate: null,
      heightCm: 176,
      activityLevel: null,
      objective: 'MAINTAIN',
    })
    vi.spyOn(client, 'fetchWellnessSummary').mockResolvedValue({
      date: '2026-12-22',
      targets: { steps: 10000, activeMinutes: 45, sleepMin: 480 },
      sleep: null,
      activity: null,
      mood: null,
    })
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    window.localStorage.removeItem(THEME_STORAGE_KEY)
    document.documentElement.removeAttribute('data-theme')
  })

  it('N1 & N2a: searches Greek yogurt, preserves Snacks, previews 120 kcal, saves once, updates Today (846 left), and undo restores totals', async () => {
    let added = false
    vi.spyOn(client, 'searchProducts').mockResolvedValue({
      query: 'Greek yogurt',
      page: 1,
      pageSize: 10,
      items: [GREEK_YOGURT],
    } as client.ProductSearchResult)
    vi.spyOn(client, 'fetchProductById').mockResolvedValue(GREEK_YOGURT)
    vi.spyOn(client, 'fetchDiaryEntries').mockImplementation(async () =>
      added ? [...BASE_ENTRIES, ADDED_YOGURT_ENTRY] : BASE_ENTRIES,
    )
    vi.spyOn(client, 'fetchDiarySummary').mockImplementation(async (date) =>
      makeSummary(date, added),
    )
    const createSpy = vi.spyOn(client, 'createDiaryEntry').mockImplementation(async () => {
      added = true
      return ADDED_YOGURT_ENTRY
    })
    const deleteSpy = vi.spyOn(client, 'deleteDiaryEntry').mockImplementation(async () => {
      added = false
    })

    // Start in Lookup with search mode and select Snacks
    renderFlow('/lookup?meal=SNACK')
    expect(document.documentElement.getAttribute('data-theme')).toBe(theme)
    fireEvent.change(screen.getByLabelText('Destination meal'), { target: { value: 'SNACK' } })
    fireEvent.submit(screen.getByLabelText('Search by name or brand').closest('form')!)

    const searchInput = screen.getByLabelText('Product name')
    fireEvent.change(searchInput, { target: { value: 'Greek yogurt' } })
    fireEvent.submit(searchInput.closest('form')!)

    const productLink = await screen.findByRole('link', { name: /Greek yogurt/i })
    expect(productLink).toHaveAttribute('href', '/products/prod-greek-yogurt?meal=SNACK')
    fireEvent.click(productLink)

    // Meal retained as SNACK; enter 150 g -> preview 120 kcal
    expect(await screen.findByLabelText('Meal')).toHaveValue('SNACK')
    fireEvent.change(screen.getByLabelText(/Amount \(g\)/i), { target: { value: '150' } })
    expect(screen.getByTestId('serving-preview-kcal')).toHaveTextContent('120 kcal')

    // Save once
    fireEvent.click(screen.getByRole('button', { name: 'Add to snacks' }))
    await waitFor(() => expect(createSpy).toHaveBeenCalledTimes(1))
    expect(createSpy).toHaveBeenCalledWith({
      productId: 'prod-greek-yogurt',
      weightG: 150,
      mealType: 'SNACK',
    })

    // Diary reflects Snacks 105 -> 225, total 1,234 -> 1,354, macros 104/140/42
    expect(await screen.findByTestId('undo-entry-banner')).toBeInTheDocument()
    const snacksSection = document.querySelector('[data-meal-type="SNACK"]') as HTMLElement
    expect(snacksSection).toHaveTextContent('225 kcal')
    expect(screen.getByText('1,354')).toBeInTheDocument()
    expect(screen.getByText('104 g')).toBeInTheDocument()
    expect(screen.getByText('140 g')).toBeInTheDocument()
    expect(screen.getByText('42 g')).toBeInTheDocument()

    // Undo removes ONLY the newly added entry and restores totals
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(deleteSpy).toHaveBeenCalledWith('e-new-yogurt'))
    await waitFor(() => {
      expect(screen.getByText('1,234')).toBeInTheDocument()
    })
    expect(document.querySelector('[data-meal-type="SNACK"]')).toHaveTextContent('105 kcal')
    expect(screen.getByText('89 g')).toBeInTheDocument()
    expect(screen.getByText('134 g')).toBeInTheDocument()
    expect(screen.getByText('38 g')).toBeInTheDocument()

    // Re-add and verify Today reflects 846 left
    added = true
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={qc}>
        <ThemeProvider>
          <MemoryRouter initialEntries={['/today']}>
            <DashboardPage />
          </MemoryRouter>
        </ThemeProvider>
      </QueryClientProvider>,
    )
    expect(await screen.findByText('846')).toBeInTheDocument()
  })

  it('N2b: handles cancelled scan, unmatched barcode with search fallback, and recognised barcode opening quantity entry', async () => {
    vi.mocked(barcodeScan.isNativeBarcodeScanAvailable).mockResolvedValue(true)
    const createSpy = vi.spyOn(client, 'createDiaryEntry')

    // 1. Cancelled scan creates no entry
    vi.mocked(barcodeScan.scanBarcodeNative).mockResolvedValueOnce(null)
    renderFlow('/lookup?meal=SNACK')
    expect(document.documentElement.getAttribute('data-theme')).toBe(theme)
    const scanBtn = await screen.findByRole('button', { name: /Scan barcode/i })
    fireEvent.click(scanBtn)
    expect(await screen.findByText(/Scan cancelled/i)).toBeInTheDocument()
    expect(createSpy).not.toHaveBeenCalled()

    // 2. Unmatched barcode leaves search usable
    vi.mocked(barcodeScan.scanBarcodeNative).mockResolvedValueOnce('9999999999999')
    vi.spyOn(client, 'fetchProductByBarcode').mockRejectedValueOnce(new Error('Product not found'))
    fireEvent.click(scanBtn)
    expect(await screen.findByText(/Product not found/i)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Search by name instead' }))
    expect(screen.getByLabelText('Product name')).toBeInTheDocument()

    // 3. Recognised barcode opens quantity entry with meal retained
    vi.mocked(barcodeScan.scanBarcodeNative).mockResolvedValueOnce(GREEK_YOGURT.barcode!)
    vi.spyOn(client, 'fetchProductByBarcode').mockResolvedValueOnce(GREEK_YOGURT)
    vi.spyOn(client, 'fetchProductById').mockResolvedValueOnce(GREEK_YOGURT)
    fireEvent.click(await screen.findByRole('button', { name: /Scan barcode/i }))
    expect(await screen.findByLabelText(/Amount \(g\)/i)).toBeInTheDocument()
    expect(screen.getByLabelText('Meal')).toHaveValue('SNACK')
  })

  it('N3: groups vitamins & minerals with units, targets, progress and distinguishes unavailable from measured zero across dates', async () => {
    const today = formatLocalDate()
    const yesterday = shiftLocalDate(today, -1)

    vi.spyOn(client, 'fetchDiarySummary').mockImplementation(async (date) => {
      if (date === yesterday) {
        return {
          date,
          totals: [
            { code: 'vitamin_c', amount: 0, unit: 'mg', target: 80 }, // measured zero
            // vitamin_d omitted -> unavailable
            { code: 'iron', amount: 14, unit: 'mg', target: 14 },
          ],
          water: { amountMl: 0, targetMl: 2500 },
        }
      }
      return {
        date,
        totals: [
          { code: 'vitamin_c', amount: 60, unit: 'mg', target: 80 },
          { code: 'vitamin_d', amount: 0, unit: 'ug', target: 15 }, // measured zero
          { code: 'iron', amount: 7, unit: 'mg', target: 14 },
          // calcium omitted -> unavailable
        ],
        water: { amountMl: 1000, targetMl: 2500 },
      }
    })

    renderFlow(`/nutrition/nutrients?date=${today}`)
    expect(document.documentElement.getAttribute('data-theme')).toBe(theme)

    expect(await screen.findByRole('heading', { name: 'Vitamins' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Minerals' })).toBeInTheDocument()

    const vitC = document.querySelector('[data-nutrient-code="vitamin_c"]')!
    expect(vitC).toHaveAttribute('data-nutrient-state', 'measured')
    expect(vitC).toHaveTextContent('60 / 80 mg')

    const vitD = document.querySelector('[data-nutrient-code="vitamin_d"]')!
    expect(vitD).toHaveAttribute('data-nutrient-state', 'zero')
    expect(vitD).toHaveTextContent('0 / 15 µg')

    const calcium = document.querySelector('[data-nutrient-code="calcium"]')!
    expect(calcium).toHaveAttribute('data-nutrient-state', 'unavailable')
    expect(calcium).toHaveTextContent('Unavailable')

    // Switch to previous day and verify values change truthfully
    fireEvent.click(screen.getByRole('button', { name: 'Previous day' }))
    await waitFor(() => {
      expect(document.querySelector('[data-nutrient-code="vitamin_c"]')).toHaveAttribute(
        'data-nutrient-state',
        'zero',
      )
      expect(document.querySelector('[data-nutrient-code="vitamin_d"]')).toHaveAttribute(
        'data-nutrient-state',
        'unavailable',
      )
      expect(document.querySelector('[data-nutrient-code="iron"]')).toHaveTextContent('14 / 14 mg')
    })
  })
})
