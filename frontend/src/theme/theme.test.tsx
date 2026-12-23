import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { THEME_STORAGE_KEY, ThemeProvider, ThemeToggleButton, useTheme } from './theme'

function ThemeProbe() {
  const { theme, isExplicit, setTheme } = useTheme()
  return (
    <div>
      <span data-testid="theme-value">{theme}</span>
      <span data-testid="theme-explicit">{String(isExplicit)}</span>
      <button type="button" onClick={() => setTheme('day')}>
        Force day
      </button>
      <ThemeToggleButton />
    </div>
  )
}

function mockMatchMedia(prefersDark: boolean) {
  const listeners = new Set<(e: MediaQueryListEvent) => void>()
  const media = {
    matches: prefersDark,
    media: '(prefers-color-scheme: dark)',
    onchange: null,
    addEventListener: (_: string, cb: (e: MediaQueryListEvent) => void) => listeners.add(cb),
    removeEventListener: (_: string, cb: (e: MediaQueryListEvent) => void) => listeners.delete(cb),
    addListener: (cb: (e: MediaQueryListEvent) => void) => listeners.add(cb),
    removeListener: (cb: (e: MediaQueryListEvent) => void) => listeners.delete(cb),
    dispatchEvent: () => true,
  }
  vi.stubGlobal('matchMedia', vi.fn(() => media))
  return {
    emit(nextDark: boolean) {
      media.matches = nextDark
      listeners.forEach((cb) => cb({ matches: nextDark } as MediaQueryListEvent))
    },
  }
}

describe('ThemeProvider & ThemeToggleButton', () => {
  beforeEach(() => {
    window.localStorage.clear()
    document.documentElement.removeAttribute('data-theme')
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('defaults to system dark preference when no explicit choice is stored', () => {
    mockMatchMedia(true)
    render(
      <ThemeProvider>
        <ThemeProbe />
      </ThemeProvider>,
    )

    expect(screen.getByTestId('theme-value')).toHaveTextContent('dark')
    expect(screen.getByTestId('theme-explicit')).toHaveTextContent('false')
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
    expect(screen.getByTestId('theme-toggle')).toHaveAttribute('aria-label', 'Switch to day theme')
  })

  it('tracks live system changes until the user makes an explicit selection', () => {
    const mm = mockMatchMedia(false)
    render(
      <ThemeProvider>
        <ThemeProbe />
      </ThemeProvider>,
    )

    expect(screen.getByTestId('theme-value')).toHaveTextContent('day')

    act(() => mm.emit(true))
    expect(screen.getByTestId('theme-value')).toHaveTextContent('dark')

    fireEvent.click(screen.getByTestId('theme-toggle'))
    expect(screen.getByTestId('theme-value')).toHaveTextContent('day')
    expect(screen.getByTestId('theme-explicit')).toHaveTextContent('true')
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('day')

    // System flips back to dark, explicit user choice must win.
    act(() => mm.emit(true))
    expect(screen.getByTestId('theme-value')).toHaveTextContent('day')
  })

  it('restores explicit persisted theme over system preference', () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, 'dark')
    mockMatchMedia(false)

    render(
      <ThemeProvider>
        <ThemeProbe />
      </ThemeProvider>,
    )

    expect(screen.getByTestId('theme-value')).toHaveTextContent('dark')
    expect(screen.getByTestId('theme-explicit')).toHaveTextContent('true')
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
  })
})
