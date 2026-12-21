import { useState } from 'react'
import { Link, NavLink } from 'react-router-dom'
import { IconBars, IconBook, IconGear, IconHome, IconPlus } from '../ui/Icons'
import QuickLogSheet from '../wellness/QuickLogSheet'

export default function AppNavigation({
  loggedIn,
  canModerate,
}: {
  loggedIn: boolean
  canModerate: boolean
}) {
  const [quickLogOpen, setQuickLogOpen] = useState(false)

  return (
    <>
      <header className="topbar app-topbar">
        <Link to={loggedIn ? '/today' : '/'} className="brand">
          NutriTrack
        </Link>
        {loggedIn && (
          <nav className="topnav desktop-nav" aria-label="Primary">
            <NavLink to="/today">Dashboard</NavLink>
            <NavLink to="/diary">Diary</NavLink>
            <NavLink to="/health">Health</NavLink>
            <NavLink to="/sleep">Sleep</NavLink>
            <NavLink to="/analytics">Analytics</NavLink>
            <NavLink to="/lookup">Lookup</NavLink>
            {canModerate && <NavLink to="/moderation">Moderation</NavLink>}
            <NavLink to="/settings">Settings</NavLink>
          </nav>
        )}
      </header>
      {loggedIn && (
        <>
          <nav className="bottom-nav bottom-nav-split" aria-label="Primary mobile">
            <NavLink to="/today" className="tab-link">
              <IconHome className="tab-icon" />
              <span>Dashboard</span>
            </NavLink>
            <NavLink to="/diary" className="tab-link">
              <IconBook className="tab-icon" />
              <span>Diary</span>
            </NavLink>
            <div className="bottom-nav-split-fab" role="group" aria-label="Quick logging">
              <Link to="/lookup" className="bottom-nav-fab-primary" aria-label="Track food">
                <IconPlus className="bottom-nav-fab-icon" />
              </Link>
              <button
                type="button"
                className="bottom-nav-fab-secondary"
                aria-label="More logging options"
                aria-haspopup="dialog"
                aria-expanded={quickLogOpen}
                onClick={() => setQuickLogOpen((current) => !current)}
              >
                <svg viewBox="0 0 24 24" className="preview-split-fab-chevron" aria-hidden="true">
                  <path
                    fill="currentColor"
                    d="M7.4 14.6a1 1 0 0 1 0-1.4l3.9-3.9a1 1 0 0 1 1.4 0l3.9 3.9a1 1 0 0 1-1.4 1.4L12 11.4l-3.2 3.2a1 1 0 0 1-1.4 0z"
                  />
                </svg>
              </button>
            </div>
            <NavLink to="/analytics" className="tab-link">
              <IconBars className="tab-icon" />
              <span>Analytics</span>
            </NavLink>
            <NavLink to="/settings" className="tab-link">
              <IconGear className="tab-icon" />
              <span>Settings</span>
            </NavLink>
          </nav>

          <QuickLogSheet open={quickLogOpen} onClose={() => setQuickLogOpen(false)} />
        </>
      )}
    </>
  )
}
