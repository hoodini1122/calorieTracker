import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import PreviewDashboardPage from './PreviewDashboardPage'
import PreviewHealthPage from './PreviewHealthPage'
import PreviewIndexPage from './PreviewIndexPage'
import PreviewSleepPage from './PreviewSleepPage'

describe('preview wellness pages', () => {
  it('lists all preview routes including health and sleep', () => {
    render(
      <MemoryRouter>
        <PreviewIndexPage />
      </MemoryRouter>,
    )

    expect(screen.getByRole('link', { name: /^Today/i })).toHaveAttribute('href', '/preview/dashboard')
    expect(screen.getByRole('link', { name: /^Health \(mock data\)/i })).toHaveAttribute(
      'href',
      '/preview/health',
    )
    expect(screen.getByRole('link', { name: /^Sleep \(mock data\)/i })).toHaveAttribute(
      'href',
      '/preview/sleep',
    )
    expect(screen.getByRole('link', { name: /^Diary/i })).toHaveAttribute('href', '/preview/diary')
    expect(screen.getByRole('link', { name: /^Analytics/i })).toHaveAttribute('href', '/preview/analytics')
    expect(screen.getByRole('link', { name: /^Lookup/i })).toHaveAttribute('href', '/preview/lookup')
  })

  it('renders a mid-density 3-domain summary with insights on PreviewDashboardPage', () => {
    render(
      <MemoryRouter>
        <PreviewDashboardPage />
      </MemoryRouter>,
    )

    expect(screen.getByText(/Preview data/i)).toBeInTheDocument()
    expect(screen.getByLabelText('Calories and macros')).toBeInTheDocument()
    expect(screen.getByLabelText(/Calories left/i)).toBeInTheDocument()
    expect(screen.getByLabelText('Macros left')).toBeInTheDocument()
    expect(screen.getByLabelText('Protein target progress')).toBeInTheDocument()

    // Health hero + 2x2 secondary tile grid + 7d sparkline
    expect(screen.getByRole('heading', { name: 'Health' })).toBeInTheDocument()
    expect(screen.getByText('9,420')).toBeInTheDocument()
    expect(screen.getByLabelText('7-day steps trend')).toBeInTheDocument()
    expect(screen.getByLabelText('Secondary health metrics')).toBeInTheDocument()
    expect(screen.getByText('48 min')).toBeInTheDocument()
    expect(screen.getByText('1,850 ml')).toBeInTheDocument()
    expect(screen.getByText('58 bpm')).toBeInTheDocument()

    // Sleep hero + compact stages bar
    expect(screen.getByRole('heading', { name: 'Sleep' })).toBeInTheDocument()
    expect(screen.getByText('7h 42m')).toBeInTheDocument()
    expect(screen.getByLabelText('Last night sleep stages breakdown')).toBeInTheDocument()

    // Combined At a glance insights card replaces standalone Vitamins/Minerals/Weight cards
    expect(screen.getByRole('heading', { name: 'At a glance' })).toBeInTheDocument()
    expect(screen.getByLabelText('30-day weight sparkline')).toBeInTheDocument()
    expect(screen.getByLabelText('Micronutrient highlights')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Vitamins' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Minerals' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Weight' })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Filter by domain')).not.toBeInTheDocument()

    // Clear Details links to each domain
    const detailsLinks = screen.getAllByRole('link', { name: 'Details' })
    expect(detailsLinks.map((el) => el.getAttribute('href'))).toEqual([
      '/preview/analytics',
      '/preview/health',
      '/preview/sleep',
      '/preview/analytics',
    ])

    // Day strip updates all domains
    fireEvent.click(screen.getByRole('button', { name: 'Fri, Jul 17' }))
    expect(screen.getByText('6,420')).toBeInTheDocument()
    expect(screen.getByText('5h 42m')).toBeInTheDocument()
  })

  it('keeps food logging 1-tap and exposes 5 wellness quick-add actions in 2 taps', () => {
    render(
      <MemoryRouter>
        <PreviewDashboardPage />
      </MemoryRouter>,
    )

    // 1-tap primary food FAB
    expect(screen.getByRole('link', { name: 'Track food' })).toHaveAttribute('href', '/lookup')

    // 2nd tap opens quick-add drawer
    const moreBtn = screen.getByRole('button', { name: 'More logging options' })
    expect(moreBtn).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(moreBtn)
    expect(moreBtn).toHaveAttribute('aria-expanded', 'true')

    expect(screen.getByRole('dialog', { name: 'Quick log' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Log water/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Log weight/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Log sleep/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Log steps/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Log mood/i })).toBeInTheDocument()

    // Clicking an action shows mock confirmation feedback
    fireEvent.click(screen.getByRole('button', { name: /Log water/i }))
    expect(screen.getByText(/Logged \+250 ml water/i)).toBeInTheDocument()

    // Escape closes the sheet
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('dialog', { name: 'Quick log' })).not.toBeInTheDocument()
  })

  it('renders PreviewSleepPage with stages and updates when switching nights', () => {
    render(
      <MemoryRouter>
        <PreviewSleepPage />
      </MemoryRouter>,
    )

    expect(screen.getByText(/Preview data/i)).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Sleep' })).toBeInTheDocument()
    expect(screen.getByText('7h 42m')).toBeInTheDocument()
    expect(screen.getByLabelText('Sleep stages breakdown')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Sat, Jul 18' }))
    expect(screen.getByText('8h 12m')).toBeInTheDocument()
  })

  it('renders PreviewHealthPage with weight chart, existing API badges, and optional biometrics', () => {
    render(
      <MemoryRouter>
        <PreviewHealthPage />
      </MemoryRouter>,
    )

    expect(screen.getByText(/Preview data/i)).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Health' })).toBeInTheDocument()
    expect(screen.getByText('9,420')).toBeInTheDocument()
    expect(screen.getByLabelText('Weight trend')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Optional biometrics' })).toBeInTheDocument()
    expect(screen.getByText('58 bpm')).toBeInTheDocument()
    expect(screen.getByText('62 ms')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Sat, Jul 18' }))
    expect(screen.getByText('12,350')).toBeInTheDocument()
  })
})
