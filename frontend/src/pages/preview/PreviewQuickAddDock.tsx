import { useEffect, useRef, useState } from 'react'
import { Link, NavLink } from 'react-router-dom'
import {
  IconBars,
  IconBolt,
  IconBook,
  IconDroplet,
  IconFootsteps,
  IconGear,
  IconHome,
  IconMoon,
  IconPlus,
  IconScale,
  IconSmile,
} from '../../ui/Icons'

type QuickActionItem = {
  id: string
  label: string
  detail: string
  badge: 'Existing API' | 'Preview'
  tone: 'hydration' | 'health' | 'sleep' | 'activity' | 'neutral'
  to: string
  confirmMessage: string
  icon: typeof IconDroplet
}

const QUICK_ACTIONS: QuickActionItem[] = [
  {
    id: 'water',
    label: 'Log water',
    detail: 'Quick-add +250 ml or open Health',
    badge: 'Existing API',
    tone: 'hydration',
    to: '/preview/health',
    confirmMessage: 'Logged +250 ml water (preview only — not saved).',
    icon: IconDroplet,
  },
  {
    id: 'weight',
    label: 'Log weight',
    detail: 'Record weigh-in (71.8 kg latest)',
    badge: 'Existing API',
    tone: 'neutral',
    to: '/preview/health',
    confirmMessage: 'Weight check-in ready (preview only — not saved).',
    icon: IconScale,
  },
  {
    id: 'sleep',
    label: 'Log sleep',
    detail: 'Bedtime, wake time & quality',
    badge: 'Preview',
    tone: 'sleep',
    to: '/preview/sleep',
    confirmMessage: 'Sleep entry ready for wake date (preview only — not saved).',
    icon: IconMoon,
  },
  {
    id: 'steps',
    label: 'Log steps',
    detail: 'Add manual walk or activity',
    badge: 'Preview',
    tone: 'health',
    to: '/preview/health',
    confirmMessage: 'Logged +1,000 steps (preview only — not saved).',
    icon: IconFootsteps,
  },
  {
    id: 'mood',
    label: 'Log mood',
    detail: 'Energy & mood check-in (1–5)',
    badge: 'Preview',
    tone: 'activity',
    to: '/preview/health',
    confirmMessage: 'Logged mood: Good 4 / 5 (preview only — not saved).',
    icon: IconSmile,
  },
]

export default function PreviewQuickAddDock() {
  const [open, setOpen] = useState(false)
  const [feedback, setFeedback] = useState<string | null>(null)
  const closeRef = useRef<HTMLButtonElement | null>(null)

  useEffect(() => {
    if (!open) return
    closeRef.current?.focus()
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open])

  function handleQuickLog(item: QuickActionItem) {
    setFeedback(item.confirmMessage)
  }

  return (
    <>
      {feedback && (
        <div className="preview-toast" role="status" aria-live="polite">
          <span>{feedback}</span>
          <button
            type="button"
            className="preview-toast-close"
            aria-label="Dismiss preview notification"
            onClick={() => setFeedback(null)}
          >
            Dismiss
          </button>
        </div>
      )}

      <nav className="preview-bottom-dock" aria-label="Preview mobile navigation">
        <NavLink to="/preview/dashboard" className="preview-dock-tab">
          <IconHome className="tab-icon" />
          <span>Today</span>
        </NavLink>
        <NavLink to="/preview/diary" className="preview-dock-tab">
          <IconBook className="tab-icon" />
          <span>Diary</span>
        </NavLink>

        <div className="preview-split-fab" role="group" aria-label="Quick logging">
          <Link to="/lookup" className="preview-split-fab-primary" aria-label="Track food">
            <IconPlus className="preview-split-fab-icon" />
          </Link>
          <button
            type="button"
            className="preview-split-fab-secondary"
            aria-label="More logging options"
            aria-haspopup="dialog"
            aria-expanded={open}
            onClick={() => setOpen((current) => !current)}
          >
            <svg viewBox="0 0 24 24" className="preview-split-fab-chevron" aria-hidden="true">
              <path
                fill="currentColor"
                d="M7.4 14.6a1 1 0 0 1 0-1.4l3.9-3.9a1 1 0 0 1 1.4 0l3.9 3.9a1 1 0 0 1-1.4 1.4L12 11.4l-3.2 3.2a1 1 0 0 1-1.4 0z"
              />
            </svg>
          </button>
        </div>

        <NavLink to="/preview/analytics" className="preview-dock-tab">
          <IconBars className="tab-icon" />
          <span>Insights</span>
        </NavLink>
        <NavLink to="/preview" end className="preview-dock-tab">
          <IconGear className="tab-icon" />
          <span>Index</span>
        </NavLink>
      </nav>

      {open && (
        <div
          className="sheet-backdrop preview-sheet-backdrop"
          onClick={(event) => {
            if (event.target === event.currentTarget) setOpen(false)
          }}
        >
          <section
            className="sheet preview-quick-sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby="quick-log-heading"
          >
            <div className="preview-quick-sheet-header">
              <div>
                <p className="sheet-kicker">Preview · Split FAB drawer</p>
                <h2 id="quick-log-heading">Quick log</h2>
              </div>
              <button
                ref={closeRef}
                type="button"
                className="btn btn-secondary btn-compact preview-sheet-close-btn"
                onClick={() => setOpen(false)}
              >
                Close
              </button>
            </div>

            <p className="preview-quick-sheet-sub">
              Tap <strong>+</strong> for 1-tap food logging. Use this drawer for health and sleep
              in 2 taps.
            </p>

            <ul className="preview-quick-list">
              {QUICK_ACTIONS.map((item) => {
                const Icon = item.icon
                return (
                  <li key={item.id} className="preview-quick-row">
                    <button
                      type="button"
                      className="preview-quick-action"
                      onClick={() => handleQuickLog(item)}
                    >
                      <span className={`card-icon card-icon-${item.tone}`} aria-hidden="true">
                        <Icon />
                      </span>
                      <span className="preview-quick-copy">
                        <span className="preview-quick-title-row">
                          <strong>{item.label}</strong>
                          <span
                            className={`preview-badge ${
                              item.badge === 'Existing API'
                                ? 'preview-badge-existing'
                                : 'preview-badge-mock'
                            }`}
                          >
                            {item.badge}
                          </span>
                        </span>
                        <span className="preview-quick-detail">{item.detail}</span>
                      </span>
                    </button>
                    <Link
                      to={item.to}
                      className="preview-quick-open-link"
                      aria-label={`Open ${item.label.replace(/^Log /, '')} screen`}
                      onClick={() => setOpen(false)}
                    >
                      Open
                    </Link>
                  </li>
                )
              })}
            </ul>

            <div className="preview-quick-sheet-footer">
              <Link to="/lookup" className="btn btn-primary preview-quick-food-link">
                <IconBolt className="tab-icon" />
                <span>Track food instead (/lookup)</span>
              </Link>
            </div>
          </section>
        </div>
      )}
    </>
  )
}
