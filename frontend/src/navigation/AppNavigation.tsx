import { Link, useLocation } from 'react-router-dom'
import { ThemeToggleButton } from '../theme/theme'
import {
  IconDumbbell,
  IconHeartPulse,
  IconNavHome,
  IconSettingsOutline,
  IconUtensils,
} from '../ui/v5/v5Icons'

type DomainKey = 'today' | 'nutrition' | 'training' | 'health'

const PRIMARY_TABS: Array<{
  key: DomainKey
  label: string
  to: string
  Icon: typeof IconNavHome
}> = [
  { key: 'today', label: 'Today', to: '/today', Icon: IconNavHome },
  { key: 'nutrition', label: 'Nutrition', to: '/diary', Icon: IconUtensils },
  { key: 'training', label: 'Training', to: '/training', Icon: IconDumbbell },
  { key: 'health', label: 'Health', to: '/health', Icon: IconHeartPulse },
]

function isTabActive(key: DomainKey, pathname: string): boolean {
  if (key === 'today') return pathname === '/today'
  if (key === 'nutrition') {
    return (
      pathname.startsWith('/diary') ||
      pathname.startsWith('/nutrition') ||
      pathname.startsWith('/lookup') ||
      pathname.startsWith('/products') ||
      pathname.startsWith('/nevo') ||
      pathname.startsWith('/submit-product')
    )
  }
  if (key === 'training') return pathname.startsWith('/training')
  if (key === 'health') {
    return pathname.startsWith('/health') || pathname.startsWith('/sleep')
  }
  return false
}

const ROOT_PATHS = new Set(['/today', '/diary', '/nutrition', '/training', '/health'])

function isRootRoute(pathname: string): boolean {
  return ROOT_PATHS.has(pathname)
}

function isV5ShellRoute(pathname: string): boolean {
  return (
    isRootRoute(pathname) ||
    pathname.startsWith('/diary') ||
    pathname.startsWith('/nutrition') ||
    pathname.startsWith('/lookup') ||
    pathname.startsWith('/products') ||
    pathname.startsWith('/nevo') ||
    pathname.startsWith('/submit-product') ||
    pathname.startsWith('/training') ||
    pathname.startsWith('/health') ||
    pathname.startsWith('/sleep')
  )
}

export default function AppNavigation({
  loggedIn,
  canModerate,
}: {
  loggedIn: boolean
  canModerate: boolean
}) {
  const { pathname } = useLocation()
  const hideTopbarOnMobile = loggedIn && isV5ShellRoute(pathname)
  const hideBottomNavOnMobile = !isRootRoute(pathname)

  return (
    <>
      <header className={`v5-topbar ${hideTopbarOnMobile ? 'v5-topbar--mobile-hidden' : ''}`.trim()}>
        <Link to={loggedIn ? '/today' : '/'} className="brand">
          NutriTrack
        </Link>
        {loggedIn && (
          <nav className="v5-desktop-nav" aria-label="Primary">
            {PRIMARY_TABS.map(({ key, label, to }) => {
              const active = isTabActive(key, pathname)
              return (
                <Link
                  key={key}
                  to={to}
                  data-domain={key}
                  className={active ? 'is-active' : undefined}
                  aria-current={active ? 'page' : undefined}
                >
                  {label}
                </Link>
              )
            })}
            {canModerate && (
              <Link
                to="/moderation"
                className={pathname.startsWith('/moderation') ? 'is-active' : undefined}
                aria-current={pathname.startsWith('/moderation') ? 'page' : undefined}
              >
                Moderation
              </Link>
            )}
          </nav>
        )}
        <div className="v5-topbar-actions">
          <ThemeToggleButton />
          {loggedIn && (
            <Link
              to="/settings"
              className="v5-icon-link"
              aria-label="Settings"
              title="Settings"
            >
              <IconSettingsOutline />
            </Link>
          )}
        </div>
      </header>
      {loggedIn && (
        <nav
          className={`v5-bottom-nav ${hideBottomNavOnMobile ? 'v5-bottom-nav--hidden' : ''}`.trim()}
          aria-label="Primary mobile"
        >
          {PRIMARY_TABS.map(({ key, label, to, Icon }) => {
            const active = isTabActive(key, pathname)
            return (
              <Link
                key={key}
                to={to}
                data-domain={key}
                className={`v5-bottom-nav-item ${active ? 'is-active' : ''}`.trim()}
                aria-current={active ? 'page' : undefined}
              >
                <span className="v5-bottom-nav-pill" aria-hidden="true">
                  <Icon />
                </span>
                <span>{label}</span>
              </Link>
            )
          })}
        </nav>
      )}
    </>
  )
}
