import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import { fetchExerciseById, fetchExerciseHistory } from '../../api/trainingClient'
import { formatLocalDate, shiftLocalDate } from '../../diary/formatDay'
import { formatEquipmentLabel } from '../../training/planDraftStore'
import { formatKg } from '../../training/volume'
import { SegmentedSelector } from '../../ui/v5'
import {
  IconArrowLeft,
  IconChevronRight,
  IconInfo,
  IconTrendingUp,
  IconTrophy,
} from '../../ui/v5/v5Icons'

type RangeKey = '42' | '90' | '365'

function formatShortDate(iso: string): string {
  const dt = new Date(`${iso}T12:00:00Z`)
  if (!Number.isFinite(dt.getTime())) return iso
  return dt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
}

function AreaTrendChart({
  sessions,
}: {
  sessions: Array<{ date: string; topSet: { kg: number; reps: number } }>
}) {
  if (sessions.length === 0) return null
  const ordered = [...sessions].reverse()
  const vals = ordered.map((s) => s.topSet.kg)
  const rawMin = Math.min(...vals)
  const rawMax = Math.max(...vals)
  const min = Math.floor((rawMin - 5) / 5) * 5
  const max = Math.ceil(rawMax / 5) * 5
  const span = Math.max(5, max - min)

  const W = 324
  const H = 152
  const PAD_L = 32
  const PAD_R = 10
  const PAD_T = 14
  const PAD_B = 26
  const innerW = W - PAD_L - PAD_R
  const innerH = H - PAD_T - PAD_B
  const xFor = (i: number) =>
    ordered.length <= 1 ? PAD_L + innerW / 2 : PAD_L + (i / (ordered.length - 1)) * innerW
  const yFor = (v: number) => PAD_T + innerH - ((v - min) / span) * innerH

  const lineD = ordered
    .map((s, i) => `${i === 0 ? 'M' : 'L'} ${xFor(i).toFixed(1)} ${yFor(s.topSet.kg).toFixed(1)}`)
    .join(' ')
  const areaD = `${lineD} L ${xFor(ordered.length - 1).toFixed(1)} ${(PAD_T + innerH).toFixed(1)} L ${xFor(0).toFixed(1)} ${(PAD_T + innerH).toFixed(1)} Z`

  const ticks = [min, min + span / 3, min + (2 * span) / 3, max]
  const midIdx = Math.floor((ordered.length - 1) / 2)

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      style={{ width: '100%', height: 'auto', display: 'block', marginTop: 10 }}
      role="img"
      aria-label="Heaviest set progression"
      data-testid="exercise-trend-chart"
    >
      <defs>
        <linearGradient id="v5ExAreaGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--v5-training-action)" stopOpacity="0.22" />
          <stop offset="100%" stopColor="var(--v5-training-action)" stopOpacity="0.01" />
        </linearGradient>
      </defs>

      {ticks.map((t, idx) => {
        const y = yFor(t)
        return (
          <g key={idx}>
            <line
              x1={PAD_L}
              x2={W - PAD_R}
              y1={y}
              y2={y}
              stroke="var(--v5-divider)"
              strokeDasharray="3 4"
            />
            <text x={PAD_L - 8} y={y + 3.5} textAnchor="end" fontSize="10.5" fill="var(--v5-secondary)">
              {Math.round(t)}
            </text>
          </g>
        )
      })}

      <path d={areaD} fill="url(#v5ExAreaGrad)" />
      <path
        d={lineD}
        fill="none"
        stroke="var(--v5-training-action)"
        strokeWidth={2.6}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {ordered.map((s, i) => {
        const isLast = i === ordered.length - 1
        return (
          <circle
            key={s.date + i}
            cx={xFor(i)}
            cy={yFor(s.topSet.kg)}
            r={isLast ? 4.5 : 3.2}
            fill="var(--v5-training-action)"
            stroke="var(--v5-card)"
            strokeWidth={1.5}
          />
        )
      })}

      <text x={PAD_L} y={H - 5} textAnchor="start" fontSize="10.5" fill="var(--v5-secondary)">
        {formatShortDate(ordered[0].date)}
      </text>
      {ordered.length > 2 && (
        <text x={xFor(midIdx)} y={H - 5} textAnchor="middle" fontSize="10.5" fill="var(--v5-secondary)">
          {formatShortDate(ordered[midIdx].date)}
        </text>
      )}
      {ordered.length > 1 && (
        <text x={W - PAD_R} y={H - 5} textAnchor="end" fontSize="10.5" fill="var(--v5-secondary)">
          {formatShortDate(ordered[ordered.length - 1].date)}
        </text>
      )}
    </svg>
  )
}

export default function ExerciseHistoryPage() {
  const { id = '' } = useParams()
  const [range, setRange] = useState<RangeKey>('42')
  const to = formatLocalDate()
  const from = shiftLocalDate(to, -Number(range))

  const exerciseQuery = useQuery({
    queryKey: ['training', 'exercise', id],
    queryFn: () => fetchExerciseById(id),
    enabled: Boolean(id),
  })
  const historyQuery = useQuery({
    queryKey: ['training', 'exercise-history', id, from, to],
    queryFn: () => fetchExerciseHistory(id, from, to),
    enabled: Boolean(id),
  })

  const ex = exerciseQuery.data
  const data = historyQuery.data

  return (
    <main className="v5-domain-training">
      <header className="v5-tr-detail-header">
        <Link
          to={`/training/exercises/${encodeURIComponent(id)}`}
          className="v5-circle-btn"
          aria-label="Back to exercise details"
        >
          <IconArrowLeft />
        </Link>
        <h1 className="v5-tr-detail-title">Exercise history</h1>
        <Link
          to={`/training/exercises/${encodeURIComponent(id)}`}
          className="v5-circle-btn"
          aria-label="Exercise info"
        >
          <IconInfo />
        </Link>
      </header>

      <h2 className="v5-tr-large-title">{ex?.name ?? 'Exercise'}</h2>
      <p className="v5-tr-row-sub" style={{ margin: '4px 0 14px' }}>
        {ex ? `${formatEquipmentLabel(ex.equipment)} · ${ex.primary.label}` : ''}
      </p>

      <div style={{ marginBottom: 14 }}>
        <SegmentedSelector
          ariaLabel="History range"
          value={range}
          onChange={setRange}
          options={[
            { value: '42', label: '6 weeks' },
            { value: '90', label: '3 months' },
            { value: '365', label: '1 year' },
          ]}
        />
      </div>

      {historyQuery.isLoading && <p className="v5-tr-row-sub">Loading history…</p>}
      {historyQuery.isError && (
        <div className="v5-tr-card v5-tr-card--padded" role="alert">
          <p className="error">Could not load exercise history.</p>
          <button type="button" className="btn btn-secondary btn-compact" onClick={() => void historyQuery.refetch()}>
            Try again
          </button>
        </div>
      )}

      {data?.best && (
        <section className="v5-tr-card v5-tr-card--padded" data-testid="exercise-best-card">
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 }}>
            <div>
              <span className="v5-tr-row-sub">Heaviest set</span>
              <p className="v5-tr-large-title" style={{ margin: '2px 0 0', fontSize: 32 }}>
                {data.best.kg}{' '}
                <span style={{ fontSize: 15, fontWeight: 500, color: 'var(--v5-secondary)' }}>kg</span>
              </p>
            </div>
            {data.changeKg != null && (
              <span className="v5-tr-delta-pill">
                <IconTrendingUp />
                {data.changeKg > 0 ? `${data.changeKg} kg` : `${data.changeKg} kg`}
              </span>
            )}
          </div>
          <AreaTrendChart sessions={data.sessions} />
        </section>
      )}

      {data && !data.best && data.sessions.length === 0 && (
        <section className="v5-tr-card v5-tr-card--padded">
          <p className="v5-tr-row-sub" style={{ margin: 0 }}>
            No completed sessions recorded for this exercise yet.
          </p>
        </section>
      )}

      {data && data.sessions.length > 0 && (
        <>
          <div className="v5-tr-section-head">
            <h2>Recent sets</h2>
            <span className="v5-tr-row-sub">
              Last {Math.min(4, data.sessions.length)} workouts
            </span>
          </div>
          <div className="v5-tr-card">
            {data.sessions.slice(0, 4).map((s) => (
              <Link
                key={s.sessionId}
                to={`/training/summary/${encodeURIComponent(s.sessionId)}`}
                className="v5-tr-hist-row"
              >
                <span className="v5-tr-hist-date">{formatShortDate(s.date)}</span>
                <span className="v5-tr-row-copy">
                  <span className="v5-tr-row-title">
                    {s.topSet.kg} kg × {s.topSet.reps} reps
                  </span>
                  <span className="v5-tr-row-sub">
                    {s.completedSets} sets · {formatKg(s.volumeKg)} kg
                  </span>
                </span>
                {s.best && (
                  <span className="v5-tr-best-pill">
                    <IconTrophy />
                    Best
                  </span>
                )}
                <IconChevronRight className="v5-tr-row-chevron" />
              </Link>
            ))}
          </div>
        </>
      )}
    </main>
  )
}
