import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import PrivacyPage, { headingId } from './PrivacyPage'

describe('headingId', () => {
  it('matches the policy anchors', () => {
    expect(headingId('Erasing your health data')).toBe('erasing-your-health-data')
    expect(headingId('Contact')).toBe('contact')
    expect(headingId('What we read from Health Connect')).toBe('what-we-read-from-health-connect')
  })
})

describe('PrivacyPage', () => {
  it('renders the policy as headings and tables, not as raw markdown', () => {
    const { container } = render(<PrivacyPage />)

    expect(screen.getByRole('heading', { level: 1, name: 'NutriTrack privacy policy: health data' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: 'Erasing your health data' })).toHaveAttribute(
      'id',
      'erasing-your-health-data',
    )
    expect(screen.getAllByRole('table').length).toBeGreaterThan(0)
    expect(container.textContent).not.toMatch(/^#{1,3} /m)
  })

  it('shows the unfilled placeholders as written, and invents none', () => {
    render(<PrivacyPage />)
    expect(screen.getByText(/\[RELEASE DATE\]/)).toBeInTheDocument()
    expect(screen.getByText(/\[OPERATOR NAME\]/)).toBeInTheDocument()
    expect(screen.getByText(/\[CONTACT EMAIL\]/)).toBeInTheDocument()
  })

  it('does not render raw HTML from the source', () => {
    const { container } = render(<PrivacyPage />)
    expect(container.querySelector('script')).toBeNull()
  })
})
