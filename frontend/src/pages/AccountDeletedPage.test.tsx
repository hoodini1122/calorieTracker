import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import AccountDeletedPage from './AccountDeletedPage'

const native = vi.hoisted(() => ({ on: false }))
vi.mock('../platform/native', () => ({ isNativePlatform: () => native.on }))

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/account-deleted" element={<AccountDeletedPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('AccountDeletedPage', () => {
  beforeEach(() => {
    native.on = false
  })

  it('is a public page: it renders with no account state and no sign-in', () => {
    renderAt('/account-deleted')
    expect(screen.getByRole('heading', { name: /your account is being deleted/i })).toBeInTheDocument()
  })

  it('shows the [30] placeholder visibly, not filled in', () => {
    renderAt('/account-deleted')
    expect(screen.getByText(/always within \[30\] days/)).toBeInTheDocument()
  })

  it('says Health Connect may keep showing NutriTrack until the app restarts', () => {
    renderAt('/account-deleted')
    expect(screen.getByText(/keep showing NutriTrack as connected until you restart the app/)).toBeInTheDocument()
  })

  it('offers the Health Connect settings link on Android only', () => {
    native.on = false
    const { unmount } = renderAt('/account-deleted')
    expect(screen.queryByRole('button', { name: /open health connect settings/i })).toBeNull()
    unmount()

    native.on = true
    renderAt('/account-deleted')
    expect(screen.getByRole('button', { name: /open health connect settings/i })).toBeInTheDocument()
  })

  it('when the local reset did not complete, says so plainly and does not reuse the normal copy', () => {
    native.on = true
    renderAt('/account-deleted?local=incomplete')

    expect(
      screen.getByRole('heading', { name: /deleted, but this device was not fully cleared/i }),
    ).toBeInTheDocument()
    expect(screen.getByText(/may still contain some/)).toBeInTheDocument()
    expect(screen.getByText(/try to finish the clearing the next time it opens/)).toBeInTheDocument()
    expect(screen.getByText(/clearing this app's data removes it/)).toBeInTheDocument()
    expect(screen.getByText(/uninstall and reinstall NutriTrack/)).toBeInTheDocument()
    expect(screen.queryByText(/\[30\] days/)).toBeNull()
    expect(screen.getByRole('button', { name: /open health connect settings/i })).toBeInTheDocument()
  })

  it('on the web, the incomplete state points at the browser’s site data instead of uninstalling', () => {
    native.on = false
    renderAt('/account-deleted?local=incomplete')

    expect(screen.getByText(/clear this site’s data in your browser settings/)).toBeInTheDocument()
    expect(screen.queryByText(/uninstall/)).toBeNull()
    expect(screen.queryByRole('button', { name: /open health connect settings/i })).toBeNull()
  })
})
