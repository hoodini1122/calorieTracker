import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import LookupPage from './LookupPage'
import * as client from '../api/client'

vi.mock('../platform/barcodeScan', () => ({
  isNativeBarcodeScanAvailable: async () => false,
  scanBarcodeNative: async () => null,
}))

function renderLookup(initialEntry = '/lookup') {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route path="/lookup" element={<LookupPage />} />
          <Route path="/today" element={<div>Today page</div>} />
          <Route path="/diary" element={<div>Diary page</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

const frequentItem: client.FrequentProduct = {
  productId: 'prod-yogurt',
  submissionId: null,
  productName: 'Greek yogurt',
  brand: 'Farm',
  logCount: 3,
  usualWeightG: 150,
  lastMealType: 'LUNCH',
  lastConsumedAt: '2026-08-01T12:30:00Z',
}

describe('LookupPage', () => {
  beforeEach(() => {
    vi.spyOn(client, 'fetchFrequentProducts').mockResolvedValue([])
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('defaults to Add food layout with search, scan card, tabs and manual barcode', async () => {
    renderLookup()

    expect(screen.getByRole('heading', { name: 'Add food' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Scan barcode/i })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Recent' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Favourites' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'My foods' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /add your own/i })).toBeInTheDocument()
    expect(screen.getByLabelText('Manual barcode')).toBeInTheDocument()
    await waitFor(() => expect(client.fetchFrequentProducts).toHaveBeenCalled())
  })

  it('switches to search mode when submitting the search box', async () => {
    renderLookup()

    const searchBox = screen.getByLabelText('Search by name or brand')
    fireEvent.submit(searchBox.closest('form')!)

    expect(screen.getByRole('heading', { name: 'Food search' })).toBeInTheDocument()
    expect(screen.getByLabelText('Product name')).toBeInTheDocument()
    await waitFor(() => expect(client.fetchFrequentProducts).toHaveBeenCalled())
  })

  it('renders Recent rows from frequent products', async () => {
    vi.spyOn(client, 'fetchFrequentProducts').mockResolvedValue([frequentItem])

    renderLookup()

    expect(
      await screen.findByRole('button', { name: /Add Greek yogurt, 150 grams/i }),
    ).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Greek yogurt' })).toBeInTheDocument()
  })

  it('shows honest empty state when frequent list is empty', async () => {
    renderLookup()

    await waitFor(() => expect(client.fetchFrequentProducts).toHaveBeenCalled())
    expect(await screen.findByText(/No recently logged foods yet/i)).toBeInTheDocument()
  })

  it('one-tap add uses usual weight and lastMealType when meal param absent', async () => {
    vi.spyOn(client, 'fetchFrequentProducts').mockResolvedValue([frequentItem])
    const create = vi.spyOn(client, 'createDiaryEntry').mockResolvedValue({
      id: 'entry-1',
      productId: frequentItem.productId,
      submissionId: null,
      productName: frequentItem.productName,
      brand: frequentItem.brand,
      weightG: 150,
      mealType: 'LUNCH',
      consumedAt: '2026-08-09T12:00:00Z',
      createdAt: '2026-08-09T12:00:00Z',
      nutrients: [],
    })

    renderLookup()

    fireEvent.click(await screen.findByRole('button', { name: /Add Greek yogurt, 150 grams/i }))

    await waitFor(() =>
      expect(create).toHaveBeenCalledWith({
        productId: 'prod-yogurt',
        weightG: 150,
        mealType: 'LUNCH',
      }),
    )
    expect(await screen.findByText('Diary page')).toBeInTheDocument()
  })

  it('one-tap add prefers meal query param over lastMealType', async () => {
    vi.spyOn(client, 'fetchFrequentProducts').mockResolvedValue([frequentItem])
    const create = vi.spyOn(client, 'createDiaryEntry').mockResolvedValue({
      id: 'entry-2',
      productId: frequentItem.productId,
      submissionId: null,
      productName: frequentItem.productName,
      brand: frequentItem.brand,
      weightG: 150,
      mealType: 'DINNER',
      consumedAt: '2026-08-09T12:00:00Z',
      createdAt: '2026-08-09T12:00:00Z',
      nutrients: [],
    })

    renderLookup('/lookup?meal=DINNER')

    fireEvent.click(await screen.findByRole('button', { name: /Add Greek yogurt, 150 grams/i }))

    await waitFor(() =>
      expect(create).toHaveBeenCalledWith({
        productId: 'prod-yogurt',
        weightG: 150,
        mealType: 'DINNER',
      }),
    )
  })

  it('keeps manual barcode entry when frequent fetch fails', async () => {
    vi.spyOn(client, 'fetchFrequentProducts').mockRejectedValue(new Error('network'))

    renderLookup()

    expect(await screen.findByRole('button', { name: /retry/i })).toBeInTheDocument()
    expect(screen.getByText(/load recent foods/i)).toBeInTheDocument()
    expect(screen.getByLabelText('Manual barcode')).toBeInTheDocument()
  })

  it('links NEVO search results to their reference food detail while preserving meal', async () => {
    vi.spyOn(client, 'searchProducts').mockResolvedValue({
      query: 'paprika',
      page: 1,
      pageSize: 10,
      items: [
        {
          id: '0cf531b7-5978-33b8-b555-0bf50127fbaf',
          submissionId: null,
          barcode: null,
          source: 'NEVO',
          name: 'Sweet pepper green raw',
          brand: null,
          quantityLabel: null,
          servingSizeG: null,
          densityGPerMl: null,
          imageUrl: null,
          nutriScore: null,
          ingredientsText: null,
          allergenTags: [],
          offLastSyncedAt: null,
          nevoCode: '31',
          foodGroup: 'Vegetables',
          nutrients: [],
        },
      ],
    } as client.ProductSearchResult)

    renderLookup('/lookup?mode=search&meal=LUNCH')

    const input = screen.getByLabelText('Product name')
    fireEvent.change(input, { target: { value: 'paprika' } })
    fireEvent.submit(input.closest('form')!)

    const link = await screen.findByRole('link', { name: /sweet pepper green raw/i })
    expect(link).toHaveAttribute('href', '/nevo/31?meal=LUNCH')
    expect(link).toHaveTextContent('NEVO · Vegetables')
  })
})
