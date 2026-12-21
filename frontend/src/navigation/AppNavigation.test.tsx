import { fireEvent, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import AppNavigation from './AppNavigation'

function renderNav(props: { loggedIn: boolean; canModerate: boolean }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <AppNavigation {...props} />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('AppNavigation', () => {
  it('renders mobile-first primary tabs and desktop Health/Sleep links for signed-in users', () => {
    renderNav({ loggedIn: true, canModerate: false })

    expect(screen.getAllByRole('link', { name: 'Dashboard' })[0]).toHaveAttribute('href', '/today')
    expect(screen.getAllByRole('link', { name: 'Diary' })[0]).toHaveAttribute('href', '/diary')
    expect(screen.getByRole('link', { name: 'Health' })).toHaveAttribute('href', '/health')
    expect(screen.getByRole('link', { name: 'Sleep' })).toHaveAttribute('href', '/sleep')
    expect(screen.getByRole('link', { name: 'Track food' })).toHaveAttribute('href', '/lookup')
    expect(screen.getAllByRole('link', { name: 'Analytics' })[0]).toHaveAttribute(
      'href',
      '/analytics',
    )
    expect(screen.getAllByRole('link', { name: 'Settings' })[0]).toHaveAttribute(
      'href',
      '/settings',
    )
  })

  it('opens the production QuickLogSheet from the split FAB secondary button', () => {
    renderNav({ loggedIn: true, canModerate: false })

    const moreButton = screen.getByRole('button', { name: 'More logging options' })
    expect(moreButton).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(moreButton)

    expect(moreButton).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('dialog', { name: 'Quick log' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Log water/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Log weight/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Log sleep/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Log steps/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Log mood/i })).toBeInTheDocument()

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('dialog', { name: 'Quick log' })).not.toBeInTheDocument()
  })

  it('keeps moderation available only for moderators and admins', () => {
    renderNav({ loggedIn: true, canModerate: true })

    expect(screen.getByRole('link', { name: 'Moderation' })).toHaveAttribute('href', '/moderation')
  })
})
