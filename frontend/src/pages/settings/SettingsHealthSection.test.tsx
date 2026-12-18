import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import SettingsHealthSection, { progressText, summarizePass } from './SettingsHealthSection'
import * as runtime from '../../health/healthSyncRuntime'
import * as hc from '../../platform/healthConnect'
import * as access from '../../health/useHealthAccess'
import type { PassResult } from '../../health/syncHealth'

vi.mock('../../health/healthSyncRuntime', () => ({
  requestHealthSync: vi.fn(() => null),
  cancelHealthSync: vi.fn(),
  connectHealthPermissions: vi.fn(async () => ({})),
  eraseHealthData: vi.fn(async () => {}),
  subscribeHealthSync: vi.fn(() => () => {}),
}))
vi.mock('../../health/useHealthAccess', () => ({
  useHealthAccess: vi.fn(() => ({ data: { availability: 'available', runtime: 'ok', permissions: null }, isLoading: false })),
  typeAccessState: vi.fn(() => null),
}))

function renderSection() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <SettingsHealthSection />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('erase my health data', () => {
  it('asks for confirmation, calls the erase once on confirm, and says so on success', async () => {
    renderSection()

    fireEvent.click(screen.getByRole('button', { name: 'Erase my health data' }))
    expect(runtime.eraseHealthData).not.toHaveBeenCalled()
    expect(screen.getByRole('alertdialog', { name: 'Confirm erase' })).toHaveTextContent(/cannot be undone/)
    expect(screen.getByRole('alertdialog')).toHaveTextContent(/Health Connect on this phone is not changed/)

    fireEvent.click(screen.getByRole('button', { name: 'Yes, erase my health data' }))
    await waitFor(() => expect(runtime.eraseHealthData).toHaveBeenCalledTimes(1))
    expect(await screen.findByText('Your health data was erased from our servers.')).toBeInTheDocument()
  })

  it('shows an honest failure and deletes nothing locally on failure', async () => {
    vi.mocked(runtime.eraseHealthData).mockRejectedValueOnce(new Error('500'))
    renderSection()

    fireEvent.click(screen.getByRole('button', { name: 'Erase my health data' }))
    fireEvent.click(screen.getByRole('button', { name: 'Yes, erase my health data' }))

    expect(await screen.findByText('Erase failed. Nothing was deleted on this device. Try again.')).toBeInTheDocument()
    expect(screen.queryByText(/erased from our servers/)).not.toBeInTheDocument()
  })

  it('cancel leaves the data alone and calls nothing', () => {
    renderSection()
    fireEvent.click(screen.getByRole('button', { name: 'Erase my health data' }))
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(runtime.eraseHealthData).not.toHaveBeenCalled()
  })
})

describe('sync progress, cancel and BUSY', () => {
  it('a running pass shows its page count and a cancel control that cancels', () => {
    vi.mocked(runtime.subscribeHealthSync).mockImplementation((listener) => {
      listener({ state: 'running', detail: { state: 'page', pages: 2, records: 40 } })
      return () => {}
    })
    renderSection()

    expect(screen.getByText('Syncing: 2 pages so far.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel sync' }))
    expect(runtime.cancelHealthSync).toHaveBeenCalledTimes(1)
  })

  it('a queued second run shows its position rather than spinning', () => {
    vi.mocked(runtime.subscribeHealthSync).mockImplementation((listener) => {
      listener({ state: 'running', detail: { state: 'queued', position: 1 } })
      return () => {}
    })
    renderSection()
    expect(screen.getByText('Waiting for another sync to finish (position 1).')).toBeInTheDocument()
  })

  it('a busy outcome reads as a retry-later message, not an error', () => {
    const result: PassResult = { availability: 'available', runtime: 'ok', types: { HEART_RATE: { status: 'busy' } } }
    expect(summarizePass(result)).toBe('Another sync is running. It will retry on the next resume.')
    expect(progressText({ state: 'running' })).toBe('Syncing…')
  })

  it('runtime_unsupported disables sync and permissions', () => {
    vi.mocked(access.useHealthAccess).mockReturnValue({ data: { availability: null, runtime: 'runtime_unsupported', permissions: null } } as never)
    renderSection()
    expect(screen.getByRole('button', { name: 'Sync now' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Connect or change permissions' })).toBeDisabled()
  })
})

describe('privacy link', () => {
  it('shows a plain note while the URL is an M0 placeholder', () => {
    renderSection()
    expect(screen.getByText('The privacy policy link is not available yet.')).toBeInTheDocument()
  })
})

// keep the unused import referenced for type-checking the mocks
void hc
