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

function renderSection(client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  return render(
    <QueryClientProvider client={client}>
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

  it('the copy says the dashboard stays empty and that deleted days are not re-imported', () => {
    renderSection()
    fireEvent.click(screen.getByRole('button', { name: 'Erase my health data' }))
    const dialog = screen.getByRole('alertdialog', { name: 'Confirm erase' })
    expect(dialog).toHaveTextContent(/the dashboard stays empty./)
    expect(dialog).toHaveTextContent(/We do not re-import what was deleted/)
    expect(dialog).toHaveTextContent(/days you erased are not sent back/)
    expect(dialog).toHaveTextContent(/this phone sends only data from the erase point forward/)
  })

  it('shows an honest failure and deletes nothing locally on failure', async () => {
    vi.mocked(runtime.eraseHealthData).mockRejectedValueOnce(new Error('500'))
    const client = new QueryClient()
    const removeSpy = vi.spyOn(client, 'removeQueries')
    renderSection(client)

    fireEvent.click(screen.getByRole('button', { name: 'Erase my health data' }))
    fireEvent.click(screen.getByRole('button', { name: 'Yes, erase my health data' }))

    expect(await screen.findByText('Erase failed. Nothing was deleted on this device. Try again.')).toBeInTheDocument()
    expect(screen.queryByText(/erased from our servers/)).not.toBeInTheDocument()
    expect(removeSpy).not.toHaveBeenCalled()
  })

  it('after a successful erase, every cached health query is removed, so no stale value can show', async () => {
    const client = new QueryClient()
    client.setQueryData(['health', 'daily', '2026-12-18'], { date: '2026-12-18', days: [{ steps: 8123 }] })
    client.setQueryData(['health', 'sleep', '2026-12-17', '2026-12-18'], [{ durationMinutes: 412 }])
    const removeSpy = vi.spyOn(client, 'removeQueries')
    renderSection(client)

    fireEvent.click(screen.getByRole('button', { name: 'Erase my health data' }))
    fireEvent.click(screen.getByRole('button', { name: 'Yes, erase my health data' }))

    await screen.findByText('Your health data was erased from our servers.')
    expect(removeSpy).toHaveBeenCalledWith({ queryKey: ['health'] })
    expect(client.getQueryData(['health', 'daily', '2026-12-18'])).toBeUndefined()
    expect(client.getQueryData(['health', 'sleep', '2026-12-17', '2026-12-18'])).toBeUndefined()
  })

  it('cancel leaves the data alone and calls nothing', () => {
    renderSection()
    fireEvent.click(screen.getByRole('button', { name: 'Erase my health data' }))
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(runtime.eraseHealthData).not.toHaveBeenCalled()
  })

  it('the dialog is modal, moves focus into itself, and returns focus to its trigger on cancel', () => {
    renderSection()
    const trigger = screen.getByRole('button', { name: 'Erase my health data' })
    fireEvent.click(trigger)

    expect(screen.getByRole('alertdialog')).toHaveAttribute('aria-modal', 'true')
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus()

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.getByRole('button', { name: 'Erase my health data' })).toHaveFocus()
  })

  it('Tab cycles inside the dialog and Shift+Tab wraps backwards', () => {
    renderSection()
    fireEvent.click(screen.getByRole('button', { name: 'Erase my health data' }))
    const dialog = screen.getByRole('alertdialog')
    const yes = screen.getByRole('button', { name: 'Yes, erase my health data' })
    const cancel = screen.getByRole('button', { name: 'Cancel' })

    expect(cancel).toHaveFocus()
    fireEvent.keyDown(dialog, { key: 'Tab' })
    expect(yes).toHaveFocus()
    fireEvent.keyDown(dialog, { key: 'Tab', shiftKey: true })
    expect(cancel).toHaveFocus()
  })

  it('Escape closes the dialog and returns focus to its trigger', () => {
    renderSection()
    fireEvent.click(screen.getByRole('button', { name: 'Erase my health data' }))
    fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' })

    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Erase my health data' })).toHaveFocus()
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

  it('a cancelled pass says it was cancelled and progress was saved, not "Nothing new to sync"', () => {
    const result: PassResult = { availability: 'available', runtime: 'ok', types: { HEART_RATE: { status: 'cancelled' } } }
    expect(summarizePass(result)).toBe('Sync cancelled — progress saved, it will continue next time.')
    expect(summarizePass(result)).not.toBe('Nothing new to sync.')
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

// keep the unused imports referenced for type-checking the mocks
void hc
