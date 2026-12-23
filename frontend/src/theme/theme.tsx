import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { IconMoonOutline, IconSun } from '../ui/v5/v5Icons'

export type ThemeMode = 'day' | 'dark'

export const THEME_STORAGE_KEY = 'nutritrack.theme'

function readStoredTheme(): ThemeMode | null {
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY)
    if (raw === 'day' || raw === 'dark') return raw
    return null
  } catch {
    return null
  }
}

function readSystemTheme(): ThemeMode {
  try {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'day'
    }
  } catch {
    // Ignore environments without matchMedia
  }
  return 'day'
}

export function resolveInitialTheme(): ThemeMode {
  return readStoredTheme() ?? readSystemTheme()
}

export function applyThemeToDocument(theme: ThemeMode): void {
  if (typeof document === 'undefined') return
  document.documentElement.setAttribute('data-theme', theme)
  document.documentElement.style.colorScheme = theme
}

function persistTheme(theme: ThemeMode): void {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme)
  } catch {
    // Storage unavailable (private mode / quota)
  }
}

interface ThemeContextValue {
  theme: ThemeMode
  isExplicit: boolean
  setTheme: (mode: ThemeMode) => void
  toggleTheme: () => void
}

const ThemeContext = createContext<ThemeContextValue | null>(null)

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [explicitTheme, setExplicitTheme] = useState<ThemeMode | null>(() => readStoredTheme())
  const [systemTheme, setSystemTheme] = useState<ThemeMode>(() => readSystemTheme())

  const theme: ThemeMode = explicitTheme ?? systemTheme

  useEffect(() => {
    applyThemeToDocument(theme)
  }, [theme])

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = (event: MediaQueryListEvent) => {
      setSystemTheme(event.matches ? 'dark' : 'day')
    }
    if (typeof media.addEventListener === 'function') {
      media.addEventListener('change', onChange)
      return () => media.removeEventListener('change', onChange)
    }
    media.addListener(onChange)
    return () => media.removeListener(onChange)
  }, [])

  const setTheme = useCallback((mode: ThemeMode) => {
    setExplicitTheme(mode)
    persistTheme(mode)
    applyThemeToDocument(mode)
  }, [])

  const toggleTheme = useCallback(() => {
    setExplicitTheme((prev) => {
      const current = prev ?? readSystemTheme()
      const next: ThemeMode = current === 'dark' ? 'day' : 'dark'
      persistTheme(next)
      applyThemeToDocument(next)
      return next
    })
  }, [])

  const value = useMemo<ThemeContextValue>(
    () => ({
      theme,
      isExplicit: explicitTheme !== null,
      setTheme,
      toggleTheme,
    }),
    [theme, explicitTheme, setTheme, toggleTheme],
  )

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext)
  if (!ctx) {
    throw new Error('useTheme must be used within a ThemeProvider')
  }
  return ctx
}

export function ThemeToggleButton({ className = '' }: { className?: string }) {
  const { theme, toggleTheme } = useTheme()
  const isDark = theme === 'dark'
  // Per spec/BEHAVIOUR.md: The sun switches to day and the moon switches to dark.
  const label = isDark ? 'Switch to day theme' : 'Switch to dark theme'

  return (
    <button
      type="button"
      className={`v5-theme-toggle ${className}`.trim()}
      onClick={toggleTheme}
      aria-label={label}
      aria-pressed={isDark}
      data-testid="theme-toggle"
      title={label}
    >
      {isDark ? <IconSun /> : <IconMoonOutline />}
    </button>
  )
}
