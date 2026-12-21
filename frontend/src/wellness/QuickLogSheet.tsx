import { useEffect, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import {
  logActivity,
  logMood,
  logSleep,
  logWater,
  logWeight,
} from '../api/client'
import { formatLocalDate } from '../diary/formatDay'
import {
  IconBolt,
  IconDroplet,
  IconFootsteps,
  IconMoon,
  IconScale,
  IconSmile,
} from '../ui/Icons'
import { MOOD_OPTIONS, buildBedWakeIso } from './formatWellness'

export type QuickLogAction = 'menu' | 'water' | 'weight' | 'sleep' | 'steps' | 'mood'

type Props = {
  open: boolean
  onClose: () => void
  initialAction?: QuickLogAction
  selectedDate?: string
}

export default function QuickLogSheet({
  open,
  onClose,
  initialAction = 'menu',
  selectedDate = formatLocalDate(),
}: Props) {
  const queryClient = useQueryClient()
  const closeRef = useRef<HTMLButtonElement | null>(null)
  const [active, setActive] = useState<QuickLogAction>(initialAction)
  const [error, setError] = useState<string | null>(null)
  const [statusMessage, setStatusMessage] = useState<string | null>(null)

  // Form states
  const [weightKg, setWeightKg] = useState('')
  const [steps, setSteps] = useState('')
  const [activeMinutes, setActiveMinutes] = useState('')
  const [bedtime, setBedtime] = useState('23:00')
  const [wakeTime, setWakeTime] = useState('07:00')
  const [qualityScore, setQualityScore] = useState('')
  const [sleepNote, setSleepNote] = useState('')
  const [moodScore, setMoodScore] = useState<number>(4)

  useEffect(() => {
    if (!open) return
    setActive(initialAction)
    setError(null)
    setStatusMessage(null)
    closeRef.current?.focus()
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, initialAction, onClose])

  async function invalidateWellness() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['wellness-summary'] }),
      queryClient.invalidateQueries({ queryKey: ['diary-summary'] }),
      queryClient.invalidateQueries({ queryKey: ['diary-water'] }),
      queryClient.invalidateQueries({ queryKey: ['weight-history'] }),
      queryClient.invalidateQueries({ queryKey: ['sleep-logs'] }),
      queryClient.invalidateQueries({ queryKey: ['activity-logs'] }),
      queryClient.invalidateQueries({ queryKey: ['mood-logs'] }),
    ])
  }

  const waterMutation = useMutation({
    mutationFn: () => logWater({ amountMl: 250 }),
    onSuccess: async () => {
      await invalidateWellness()
      setError(null)
      setStatusMessage('Logged +250 ml water.')
    },
    onError: (err: Error) => setError(err.message),
  })

  const weightMutation = useMutation({
    mutationFn: (valueKg: number) => logWeight({ weightKg: valueKg }),
    onSuccess: async () => {
      await invalidateWellness()
      setWeightKg('')
      setError(null)
      setStatusMessage('Weight saved.')
      setActive('menu')
    },
    onError: (err: Error) => setError(err.message),
  })

  const activityMutation = useMutation({
    mutationFn: (payload: { steps: number; activeMinutes?: number }) => logActivity(payload),
    onSuccess: async () => {
      await invalidateWellness()
      setSteps('')
      setActiveMinutes('')
      setError(null)
      setStatusMessage('Activity logged.')
      setActive('menu')
    },
    onError: (err: Error) => setError(err.message),
  })

  const sleepMutation = useMutation({
    mutationFn: (payload: {
      startedAt: string
      endedAt: string
      qualityScore?: number
      note?: string
    }) => logSleep(payload),
    onSuccess: async () => {
      await invalidateWellness()
      setQualityScore('')
      setSleepNote('')
      setError(null)
      setStatusMessage('Sleep logged.')
      setActive('menu')
    },
    onError: (err: Error) => setError(err.message),
  })

  const moodMutation = useMutation({
    mutationFn: (payload: { score: number; label: string }) => logMood(payload),
    onSuccess: async () => {
      await invalidateWellness()
      setError(null)
      setStatusMessage('Mood logged.')
      setActive('menu')
    },
    onError: (err: Error) => setError(err.message),
  })

  if (!open) return null

  const busy =
    waterMutation.isPending ||
    weightMutation.isPending ||
    activityMutation.isPending ||
    sleepMutation.isPending ||
    moodMutation.isPending

  function submitWeight(event: React.FormEvent) {
    event.preventDefault()
    const parsed = Number(weightKg)
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setError('Enter a valid weight in kg.')
      return
    }
    weightMutation.mutate(parsed)
  }

  function submitSteps(event: React.FormEvent) {
    event.preventDefault()
    const parsedSteps = Number(steps)
    if (!Number.isFinite(parsedSteps) || parsedSteps <= 0) {
      setError('Enter a positive step count.')
      return
    }
    const parsedActive = activeMinutes.trim() ? Number(activeMinutes) : undefined
    if (parsedActive !== undefined && (!Number.isFinite(parsedActive) || parsedActive < 0)) {
      setError('Active minutes must be zero or positive.')
      return
    }
    activityMutation.mutate({
      steps: Math.round(parsedSteps),
      ...(parsedActive !== undefined ? { activeMinutes: Math.round(parsedActive) } : {}),
    })
  }

  function submitSleep(event: React.FormEvent) {
    event.preventDefault()
    if (!bedtime || !wakeTime) {
      setError('Enter both bedtime and wake time.')
      return
    }
    const { startedAt, endedAt } = buildBedWakeIso(selectedDate, bedtime, wakeTime)
    const parsedQuality = qualityScore.trim() ? Number(qualityScore) : undefined
    if (
      parsedQuality !== undefined &&
      (!Number.isFinite(parsedQuality) || parsedQuality < 0 || parsedQuality > 100)
    ) {
      setError('Quality score must be between 0 and 100.')
      return
    }
    const trimmedNote = sleepNote.trim()
    sleepMutation.mutate({
      startedAt,
      endedAt,
      ...(parsedQuality !== undefined ? { qualityScore: Math.round(parsedQuality) } : {}),
      ...(trimmedNote ? { note: trimmedNote } : {}),
    })
  }

  function submitMood() {
    const option = MOOD_OPTIONS.find((item) => item.score === moodScore) ?? MOOD_OPTIONS[3]
    moodMutation.mutate({ score: option.score, label: option.label })
  }

  return (
    <div
      className="sheet-backdrop preview-sheet-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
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
            <p className="sheet-kicker">
              {active === 'menu' ? 'Quick logging' : 'Back to all options'}
            </p>
            <h2 id="quick-log-heading">
              {active === 'menu' && 'Quick log'}
              {active === 'water' && 'Log water'}
              {active === 'weight' && 'Log weight'}
              {active === 'sleep' && 'Log sleep'}
              {active === 'steps' && 'Log steps'}
              {active === 'mood' && 'Log mood'}
            </h2>
          </div>
          <div className="quick-log-header-btns">
            {active !== 'menu' && (
              <button
                type="button"
                className="btn btn-secondary btn-compact preview-sheet-close-btn"
                onClick={() => {
                  setError(null)
                  setActive('menu')
                }}
              >
                Back
              </button>
            )}
            <button
              ref={closeRef}
              type="button"
              className="btn btn-secondary btn-compact preview-sheet-close-btn"
              onClick={onClose}
            >
              Close
            </button>
          </div>
        </div>

        {statusMessage && (
          <p className="success-copy quick-log-status" role="status" aria-live="polite">
            {statusMessage}
          </p>
        )}
        {error && (
          <p className="error quick-log-status" role="alert">
            {error}
          </p>
        )}

        {active === 'menu' && (
          <>
            <p className="preview-quick-sheet-sub">
              Tap <strong>+</strong> for 1-tap food logging. Use this drawer for health and sleep.
            </p>

            <ul className="preview-quick-list">
              <li className="preview-quick-row">
                <button
                  type="button"
                  className="preview-quick-action"
                  disabled={busy}
                  onClick={() => waterMutation.mutate()}
                >
                  <span className="card-icon card-icon-hydration" aria-hidden="true">
                    <IconDroplet />
                  </span>
                  <span className="preview-quick-copy">
                    <strong>Log water</strong>
                    <span className="preview-quick-detail">Add +250 ml instantly</span>
                  </span>
                </button>
                <Link to="/health" className="preview-quick-open-link" onClick={onClose}>
                  Open
                </Link>
              </li>

              <li className="preview-quick-row">
                <button
                  type="button"
                  className="preview-quick-action"
                  disabled={busy}
                  onClick={() => {
                    setError(null)
                    setActive('weight')
                  }}
                >
                  <span className="card-icon card-icon-neutral" aria-hidden="true">
                    <IconScale />
                  </span>
                  <span className="preview-quick-copy">
                    <strong>Log weight</strong>
                    <span className="preview-quick-detail">Record weigh-in in kg</span>
                  </span>
                </button>
                <Link to="/settings/weight" className="preview-quick-open-link" onClick={onClose}>
                  Open
                </Link>
              </li>

              <li className="preview-quick-row">
                <button
                  type="button"
                  className="preview-quick-action"
                  disabled={busy}
                  onClick={() => {
                    setError(null)
                    setActive('sleep')
                  }}
                >
                  <span className="card-icon card-icon-sleep" aria-hidden="true">
                    <IconMoon />
                  </span>
                  <span className="preview-quick-copy">
                    <strong>Log sleep</strong>
                    <span className="preview-quick-detail">Bedtime, wake time &amp; optional quality</span>
                  </span>
                </button>
                <Link to="/sleep" className="preview-quick-open-link" onClick={onClose}>
                  Open
                </Link>
              </li>

              <li className="preview-quick-row">
                <button
                  type="button"
                  className="preview-quick-action"
                  disabled={busy}
                  onClick={() => {
                    setError(null)
                    setActive('steps')
                  }}
                >
                  <span className="card-icon card-icon-health" aria-hidden="true">
                    <IconFootsteps />
                  </span>
                  <span className="preview-quick-copy">
                    <strong>Log steps</strong>
                    <span className="preview-quick-detail">Steps &amp; optional active minutes</span>
                  </span>
                </button>
                <Link to="/health" className="preview-quick-open-link" onClick={onClose}>
                  Open
                </Link>
              </li>

              <li className="preview-quick-row">
                <button
                  type="button"
                  className="preview-quick-action"
                  disabled={busy}
                  onClick={() => {
                    setError(null)
                    setActive('mood')
                  }}
                >
                  <span className="card-icon card-icon-activity" aria-hidden="true">
                    <IconSmile />
                  </span>
                  <span className="preview-quick-copy">
                    <strong>Log mood</strong>
                    <span className="preview-quick-detail">Quick 1–5 check-in</span>
                  </span>
                </button>
                <Link to="/health" className="preview-quick-open-link" onClick={onClose}>
                  Open
                </Link>
              </li>
            </ul>

            <div className="preview-quick-sheet-footer">
              <Link to="/lookup" className="btn btn-primary preview-quick-food-link" onClick={onClose}>
                <IconBolt className="tab-icon" />
                <span>Track food (/lookup)</span>
              </Link>
            </div>
          </>
        )}

        {active === 'water' && (
          <div className="quick-log-form">
            <p className="wellness-note-copy">Tap below to add one glass (+250 ml) to today.</p>
            <button
              type="button"
              className="btn btn-primary quick-log-submit"
              disabled={busy}
              onClick={() => waterMutation.mutate()}
            >
              {waterMutation.isPending ? 'Saving…' : 'Add +250 ml water'}
            </button>
          </div>
        )}

        {active === 'weight' && (
          <form className="quick-log-form" onSubmit={submitWeight}>
            <label className="quick-log-field">
              <span>Weight (kg)</span>
              <input
                type="number"
                step="0.1"
                min="1"
                inputMode="decimal"
                placeholder="e.g. 72.4"
                value={weightKg}
                onChange={(e) => setWeightKg(e.target.value)}
                required
              />
            </label>
            <button type="submit" className="btn btn-primary quick-log-submit" disabled={busy}>
              {weightMutation.isPending ? 'Saving…' : 'Save weight'}
            </button>
          </form>
        )}

        {active === 'steps' && (
          <form className="quick-log-form" onSubmit={submitSteps}>
            <label className="quick-log-field">
              <span>Steps</span>
              <input
                type="number"
                step="1"
                min="1"
                inputMode="numeric"
                placeholder="e.g. 8500"
                value={steps}
                onChange={(e) => setSteps(e.target.value)}
                required
              />
            </label>
            <label className="quick-log-field">
              <span>Active minutes (optional)</span>
              <input
                type="number"
                step="1"
                min="0"
                inputMode="numeric"
                placeholder="e.g. 40"
                value={activeMinutes}
                onChange={(e) => setActiveMinutes(e.target.value)}
              />
            </label>
            <button type="submit" className="btn btn-primary quick-log-submit" disabled={busy}>
              {activityMutation.isPending ? 'Saving…' : 'Save activity'}
            </button>
          </form>
        )}

        {active === 'sleep' && (
          <form className="quick-log-form" onSubmit={submitSleep}>
            <div className="quick-log-row-2">
              <label className="quick-log-field">
                <span>Bedtime</span>
                <input
                  type="time"
                  value={bedtime}
                  onChange={(e) => setBedtime(e.target.value)}
                  required
                />
              </label>
              <label className="quick-log-field">
                <span>Wake time</span>
                <input
                  type="time"
                  value={wakeTime}
                  onChange={(e) => setWakeTime(e.target.value)}
                  required
                />
              </label>
            </div>
            <label className="quick-log-field">
              <span>Quality 0–100 (optional)</span>
              <input
                type="number"
                min="0"
                max="100"
                inputMode="numeric"
                placeholder="e.g. 82"
                value={qualityScore}
                onChange={(e) => setQualityScore(e.target.value)}
              />
            </label>
            <label className="quick-log-field">
              <span>Note (optional)</span>
              <input
                type="text"
                maxLength={200}
                placeholder="How rested did you feel?"
                value={sleepNote}
                onChange={(e) => setSleepNote(e.target.value)}
              />
            </label>
            <button type="submit" className="btn btn-primary quick-log-submit" disabled={busy}>
              {sleepMutation.isPending ? 'Saving…' : 'Save sleep'}
            </button>
          </form>
        )}

        {active === 'mood' && (
          <div className="quick-log-form">
            <p className="wellness-note-copy">How is your energy today?</p>
            <div className="mood-chip-picker" role="group" aria-label="Mood rating">
              {MOOD_OPTIONS.map((option) => (
                <button
                  key={option.score}
                  type="button"
                  className={`mood-chip-btn${moodScore === option.score ? ' is-selected' : ''}`}
                  aria-pressed={moodScore === option.score}
                  onClick={() => setMoodScore(option.score)}
                >
                  <strong>{option.score}</strong>
                  <span>{option.label}</span>
                </button>
              ))}
            </div>
            <button
              type="button"
              className="btn btn-primary quick-log-submit"
              disabled={busy}
              onClick={submitMood}
            >
              {moodMutation.isPending ? 'Saving…' : 'Save mood'}
            </button>
          </div>
        )}
      </section>
    </div>
  )
}
