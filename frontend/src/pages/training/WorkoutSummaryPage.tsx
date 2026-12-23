import { useQuery } from '@tanstack/react-query'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { fetchActivityWindow } from '../../api/client'
import { fetchExercises, fetchSessionById, type WorkoutSessionDto } from '../../api/trainingClient'
import { formatKg, MUSCLE_GROUP_META } from '../../training/volume'
import {
  IconCheck,
  IconFlame,
  IconHeartOutline,
  IconShare,
  IconTrophy,
  IconX,
} from '../../ui/v5/v5Icons'

function formatClockDuration(sec: number): string {
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

function formatSummaryDate(isoDate: string): string {
  const dt = new Date(`${isoDate}T12:00:00Z`)
  if (!Number.isFinite(dt.getTime())) return isoDate
  const wd = dt.toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' })
  const day = dt.toLocaleDateString('en-GB', { day: 'numeric', timeZone: 'UTC' })
  const mon = dt.toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' })
  return `${wd}, ${day} ${mon}`
}

const MUSCLE_BAR_COLORS = [
  'var(--v5-training-weekly-3)',
  'var(--v5-training-weekly-2)',
  'var(--v5-training-weekly-1)',
]

export default function WorkoutSummaryPage() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const navState = (location.state ?? null) as { summarySession?: WorkoutSessionDto } | null

  const sessionQuery = useQuery({
    queryKey: ['training', 'session', id],
    queryFn: () => fetchSessionById(id),
    initialData: navState?.summarySession?.id === id ? navState.summarySession : undefined,
    enabled: Boolean(id),
  })
  const exercisesQuery = useQuery({
    queryKey: ['training', 'exercises'],
    queryFn: () => fetchExercises(),
  })
  const nameById = new Map((exercisesQuery.data ?? []).map((e) => [e.id, e.name]))

  const session = sessionQuery.data
  const activityQuery = useQuery({
    queryKey: ['health', 'v5', 'activity-window', session?.startedAt, session?.finishedAt],
    queryFn: () =>
      fetchActivityWindow({
        from: session!.startedAt,
        to: session!.finishedAt!,
      }),
    enabled: Boolean(session?.startedAt && session?.finishedAt),
    retry: false,
  })

  const summary = session?.summary
  const maxMuscleSets = Math.max(1, ...(summary?.setsByGroup ?? []).map((g) => g.completedSets))

  return (
    <main className="v5-domain-training v5-page--with-cta">
      <header className="v5-tr-detail-header">
        <Link to="/training" className="v5-circle-btn" aria-label="Close summary">
          <IconX />
        </Link>
        <h1 className="v5-tr-detail-title">Summary</h1>
        <button type="button" className="v5-circle-btn" aria-label="Share summary">
          <IconShare />
        </button>
      </header>

      {sessionQuery.isLoading && <p className="v5-tr-row-sub">Loading summary…</p>}
      {sessionQuery.isError && <p className="error">Could not load workout summary.</p>}

      {session && summary && (
        <>
          {/* Unified dark completion hero card */}
          <section className="v5-tr-summary-hero" aria-label="Workout complete">
            <div className="v5-tr-summary-top">
              <span className="v5-tr-summary-check" aria-hidden="true">
                <IconCheck />
              </span>
              <div>
                <p className="v5-tr-summary-eyebrow">Workout complete</p>
                <h2 className="v5-tr-summary-name">{session.name}</h2>
              </div>
            </div>
            <p className="v5-tr-summary-sub">
              {formatSummaryDate(session.localDate)}
              {session.planName ? ` · ${session.planName}` : ''}
            </p>
            <div className="v5-tr-summary-stats">
              <div className="v5-tr-summary-stat">
                <span>Duration</span>
                <strong>{formatClockDuration(summary.durationSec)}</strong>
              </div>
              <div className="v5-tr-summary-stat">
                <span>Sets</span>
                <strong>
                  {summary.completedSets}
                  <small>/ {summary.plannedSets}</small>
                </strong>
              </div>
              <div className="v5-tr-summary-stat">
                <span>Volume</span>
                <strong>
                  {formatKg(summary.volumeKg)}
                  <small>kg</small>
                </strong>
              </div>
            </div>
          </section>

          {/* Personal best */}
          {summary.personalBests.length > 0 && (
            <>
              <div className="v5-tr-section-head">
                <h2>Personal best</h2>
              </div>
              <div className="v5-tr-card">
                {summary.personalBests.map((pb) => {
                  const delta = pb.previousKg != null ? pb.kg - pb.previousKg : null
                  return (
                    <div key={pb.exerciseId} className="v5-tr-plan-row" style={{ minHeight: 68 }}>
                      <span className="v5-tr-plan-icon v5-tr-plan-icon--amber">
                        <IconTrophy />
                      </span>
                      <span className="v5-tr-row-copy">
                        <span className="v5-tr-row-title">{nameById.get(pb.exerciseId) ?? pb.exerciseId}</span>
                        <span className="v5-tr-row-sub">
                          {pb.kg} kg × {pb.reps} reps
                        </span>
                      </span>
                      {delta != null && delta > 0 && (
                        <span className="v5-tr-delta-pill">+{delta} kg</span>
                      )}
                    </div>
                  )
                })}
              </div>
            </>
          )}

          {/* Sets by primary muscle */}
          <div className="v5-tr-section-head">
            <h2>Sets by primary muscle</h2>
          </div>
          <div className="v5-tr-card v5-tr-card--padded" style={{ padding: '10px 17px' }}>
            {summary.setsByGroup.map((g, idx) => {
              const pct = Math.max(8, Math.round((g.completedSets / maxMuscleSets) * 100))
              return (
                <div key={g.group} className="v5-tr-bar-row">
                  <span style={{ fontWeight: 600 }}>{MUSCLE_GROUP_META[g.group]?.label ?? g.group}</span>
                  <div className="v5-tr-bar-track">
                    <div
                      className="v5-tr-bar-fill"
                      style={{
                        width: `${pct}%`,
                        background: MUSCLE_BAR_COLORS[Math.min(idx, MUSCLE_BAR_COLORS.length - 1)],
                      }}
                    />
                  </div>
                  <span style={{ textAlign: 'right', fontSize: 12.5, color: 'var(--v5-secondary)' }}>
                    {g.completedSets} sets
                  </span>
                </div>
              )
            })}
          </div>

          {/* Health Connect activity */}
          <div className="v5-tr-card" style={{ marginTop: 12 }} data-testid="workout-health-window">
            <div className="v5-tr-form-row" style={{ padding: '10px 0' }}>
              <span className="v5-tr-form-label">
                <span style={{ color: 'var(--v5-vital-heart-rate)', display: 'inline-flex' }}>
                  <IconHeartOutline />
                </span>
                Avg. heart rate
              </span>
              <strong>
                {activityQuery.data?.heartRate?.avg != null
                  ? `${Math.round(activityQuery.data.heartRate.avg)} bpm`
                  : 'Not available'}
              </strong>
            </div>
            <div className="v5-tr-form-row" style={{ padding: '10px 0' }}>
              <span className="v5-tr-form-label">
                <span style={{ color: 'var(--v5-training-action)', display: 'inline-flex' }}>
                  <IconFlame />
                </span>
                Active calories
              </span>
              <strong>
                {activityQuery.data?.activeKcal != null
                  ? `${Math.round(activityQuery.data.activeKcal)} kcal`
                  : 'Not available'}
              </strong>
            </div>
          </div>

          <div className="v5-fixed-cta-bar v5-fixed-cta-bar--training">
            <div className="v5-fixed-cta-inner">
              <button
                type="button"
                className="v5-primary-btn v5-primary-btn--training"
                onClick={() => navigate('/training')}
              >
                Done
              </button>
            </div>
          </div>
        </>
      )}
    </main>
  )
}
