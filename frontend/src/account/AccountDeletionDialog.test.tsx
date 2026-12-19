import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import AccountDeletionDialog, { DELETE_DIALOG_COPY } from './AccountDeletionDialog'
import { NOT_STARTED_MESSAGE, type DeleteAccountDeps } from './deleteAccount'

function deps(requestDeletion = vi.fn(async () => {})): DeleteAccountDeps {
  return {
    currentSub: () => 'user-a',
    requestDeletion,
    markLocalResetPending: vi.fn(async () => {}),
    resetLocalHealthState: vi.fn(async () => {}),
    clearLocalResetPending: vi.fn(async () => {}),
    clearTokens: vi.fn(async () => {}),
    clearQueries: vi.fn(),
    navigateToDeleted: vi.fn(),
  }
}

function confirmButton() {
  return screen.getByRole('button', { name: /delete my account/i })
}

describe('AccountDeletionDialog', () => {
  it('shows the plan copy exactly', () => {
    render(<AccountDeletionDialog deps={deps()} onClose={() => {}} />)
    expect(screen.getByText(DELETE_DIALOG_COPY)).toBeInTheDocument()
    expect(DELETE_DIALOG_COPY).toContain('Type DELETE to confirm.')
  })

  it('keeps the confirm button disabled until the text equals DELETE exactly', () => {
    render(<AccountDeletionDialog deps={deps()} onClose={() => {}} />)
    const input = screen.getByLabelText(/type delete to confirm/i)

    expect(confirmButton()).toBeDisabled()
    fireEvent.change(input, { target: { value: 'delete' } })
    expect(confirmButton()).toBeDisabled()
    fireEvent.change(input, { target: { value: 'DELETE ' } })
    expect(confirmButton()).toBeDisabled()
    fireEvent.change(input, { target: { value: 'DELETE' } })
    expect(confirmButton()).toBeEnabled()
  })

  it('Enter cannot submit a mismatch', () => {
    const requestDeletion = vi.fn(async () => {})
    render(<AccountDeletionDialog deps={deps(requestDeletion)} onClose={() => {}} />)
    const input = screen.getByLabelText(/type delete to confirm/i)

    fireEvent.change(input, { target: { value: 'delete' } })
    fireEvent.submit(input.closest('form')!)

    expect(requestDeletion).not.toHaveBeenCalled()
  })

  it('a double submit sends one request', async () => {
    let resolve!: () => void
    const requestDeletion = vi.fn(() => new Promise<void>((done) => (resolve = done)))
    render(<AccountDeletionDialog deps={deps(requestDeletion)} onClose={() => {}} />)
    fireEvent.change(screen.getByLabelText(/type delete to confirm/i), { target: { value: 'DELETE' } })

    fireEvent.submit(screen.getByLabelText(/type delete to confirm/i).closest('form')!)
    fireEvent.submit(screen.getByLabelText(/type delete to confirm/i).closest('form')!)
    resolve()

    await waitFor(() => expect(requestDeletion).toHaveBeenCalledTimes(1))
  })

  it('a failed request shows the message and leaves the dialog open', async () => {
    const requestDeletion = vi.fn(async () => {
      throw new Error('network down')
    })
    render(<AccountDeletionDialog deps={deps(requestDeletion)} onClose={() => {}} />)
    fireEvent.change(screen.getByLabelText(/type delete to confirm/i), { target: { value: 'DELETE' } })

    fireEvent.submit(screen.getByLabelText(/type delete to confirm/i).closest('form')!)

    expect(await screen.findByText(NOT_STARTED_MESSAGE)).toBeInTheDocument()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })
})
