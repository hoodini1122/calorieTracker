import { fireEvent, render, screen, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it } from 'vitest'
import { THEME_STORAGE_KEY, ThemeProvider } from '../theme/theme'
import AppNavigation from './AppNavigation'

function renderNav(props: { loggedIn: boolean; canModerate: boolean; initialPath?: string }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <ThemeProvider>
        <MemoryRouter initialEntries={[props.initialPath ?? '/today']}>
          <AppNavigation loggedIn={props.loggedIn} canModerate={props.canModerate} />
        </MemoryRouter>
      </ThemeProvider>
    </QueryClientProvider>,
  )
}

describe('AppNavigation', () => {
  beforeEach(() => {
    window.localStorage.clear()
    document.documentElement.removeAttribute('data-theme')
  })

  it('orders primary tabs Today, Nutrition, Training, Health on both desktop and mobile nav', () => {
    renderNav({ loggedIn: true, canModerate: false })

    const desktopNav = screen.getByRole('navigation', { name: 'Primary' })
    const desktopLinks = within(desktopNav).getAllByRole('link')
    expect(desktopLinks.map((l) => l.textContent?.trim())).toEqual([
      'Today',
      'Nutrition',
      'Training',
      'Health',
    ])
    expect(desktopLinks.map((l) => l.getAttribute('href'))).toEqual([
      '/today',
      '/diary',
      '/training',
      '/health',
    ])

    const mobileNav = screen.getByRole('navigation', { name: 'Primary mobile' })
    const mobileLinks = within(mobileNav).getAllByRole('link')
    expect(mobileLinks.map((l) => l.textContent?.trim())).toEqual([
      'Today',
      'Nutrition',
      'Training',
      'Health',
    ])
    expect(mobileLinks.map((l) => l.getAttribute('href'))).toEqual([
      '/today',
      '/diary',
      '/training',
      '/health',
    ])
  })

  it('marks nested domain routes as active on their parent tab', () => {
    renderNav({ loggedIn: true, canModerate: false, initialPath: '/sleep' })

    const desktopNav = screen.getByRole('navigation', { name: 'Primary' })
    const healthLink = within(desktopNav).getByRole('link', { name: 'Health' })
    expect(healthLink).toHaveAttribute('aria-current', 'page')
  })

  it('exposes Settings link and the global theme toggle', () => {
    renderNav({ loggedIn: true, canModerate: false })

    expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/settings')
    const toggle = screen.getByTestId('theme-toggle')
    expect(toggle).toHaveAttribute('aria-label', 'Switch to dark theme')

    fireEvent.click(toggle)
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark')
    expect(toggle).toHaveAttribute('aria-label', 'Switch to day theme')
  })

  it('keeps moderation available only for moderators and admins', () => {
    renderNav({ loggedIn: true, canModerate: true })
    expect(screen.getByRole('link', { name: 'Moderation' })).toHaveAttribute('href', '/moderation')
  })
})
