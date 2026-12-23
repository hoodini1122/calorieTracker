import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import {
  fetchSessionHistory,
  fetchTrainingWeeks,
  type SessionHistoryItem,
} from '../../api/trainingClient'
import { formatLocalDate, shiftLocalDate } from '../../diary/formatDay'
import { EXERCISE_ARTWORK, formatKg } from '../../training/volume'
import { SegmentedSelector } from '../../ui/v5'
import {
  IconArrowLeft,
  IconCalendar,
  IconChevronDown,
  IconChevronRight,
  IconFilterBars,
} from '../../ui/v5/v5Icons'

type MetricMode = 'volume' | 'duration' | 'sets'

function formatWeekTick(iso: string): string {
  const dt = new Date(`${iso}T12:00:00Z`)
  if (!Number.isFinite(dt.getTime())) return iso.slice(5)
  const day = dt.toLocaleDateString('en-GB', { day: 'numeric', timeZone: 'UTC' })
  const mon = dt.toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' })
  return `${day} ${mon}`
}

function formatHistoryDate(iso: string, today: string): string {
  if (iso === today) return 'Today'
  if (iso === shiftLocalDate(today, -1)) return 'Yesterday'
  return formatWeekTick(iso)
}

export default function WorkoutHistoryPage() {
  const today = formatLocalDate()
  const from = shiftLocalDate(today, -365)
  const [metric, setMetric] = useState<MetricMode>('volume')
  const [extraItems, setExtraItems] = useState<SessionHistoryItem[]>([])
  const [extraCursor, setExtraCursor] = useState<string | null | undefined>(undefined)
  const [loadingMore, setLoadingMore] = useState(false)
  const [moreError, setMoreError] = useState<string | null>(null)

  const historyQuery = useQuery({
    queryKey: ['training', 'history', from, today],
    queryFn: () => fetchSessionHistory({ from, to: today, limit: 30 }),
  })
  const weeksQuery = useQuery({
    queryKey: ['training', 'weeks', today, 6],
    queryFn: () => fetchTrainingWeeks(today, 6),
  })

  const baseItems = historyQuery.data?.items ?? []
  const items = extraItems.length > 0 ? [...baseItems, ...extraItems] : baseItems
  const nextBefore = extraCursor !== undefined ? extraCursor : (historyQuery.data?.nextBefore ?? null)

  const weeks = (weeksQuery.data ?? []).slice(-6)
  const latestWeek = weeks[weeks.length - 1] ?? null

  const valueForWeek = (w: (typeof weeks)[number]) =>
    metric === 'volume' ? w.volumeKg : metric === 'duration' ? Math.round(w.durationSec / 60) : w.completedSets

  const maxWeekVal = Math.max(1, ...weeks.map(valueForWeek))
  const totalLabel = latestWeek
    ? metric === 'volume'
      ? { num: formatKg(latestWeek.volumeKg), unit: 'kg', title: 'Weekly volume' }
      : metric === 'duration'
        ? { num: String(Math.round(latestWeek.durationSec / 60)), unit: 'min', title: 'Weekly duration' }
        : { num: String(latestWeek.completedSets), unit: 'sets', title: 'Weekly sets' }
    : { num: '0', unit: metric === 'volume' ? 'kg' : metric === 'duration' ? 'min' : 'sets', title: 'Weekly volume' }

  async function handleLoadMore() {
    if (!nextBefore || loadingMore) return
    setLoadingMore(true)
    setMoreError(null)
    try {
      const page = await fetchSessionHistory({ from, to: today, limit: 30, before: nextBefore })
      setExtraItems((prev) => [...prev, ...page.items])
      setExtraCursor(page.nextBefore)
    } catch (err) {
      setMoreError(err instanceof Error ? err.message : 'Could not load older workouts.')
    } finally {
      setLoadingMore(false)
    }
  }

  return (
    <main className="v5-domain-training">
      <header className="v5-tr-detail-header">
        <Link to="/training" className="v5-circle-btn" aria-label="Back to training">
          <IconArrowLeft />
        </Link>
        <h1 className="v5-tr-detail-title">Training</h1>
        <button type="button" className="v5-circle-btn" aria-label="Calendar">
          <IconCalendar />
        </button>
      </header>

      <h2 className="v5-tr-large-title" style={{ marginBottom: 14 }}>Workout history</h2>

      <div style={{ marginBottom: 14 }}>
        <SegmentedSelector
          ariaLabel="History metric"
          value={metric}
          onChange={setMetric}
          options={[
            { value: 'volume', label: 'Volume' },
            { value: 'duration', label: 'Duration' },
            { value: 'sets', label: 'Sets' },
          ]}
        />
      </div>

      {/* 6-week column chart card */}
      <section className="v5-tr-card v5-tr-card--padded">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <span className="v5-tr-row-sub">{totalLabel.title}</span>
          {latestWeek && (
            <span className="v5-tr-date-badge">
              {Number(latestWeek.weekStart.slice(8, 10))}–{formatWeekTick(latestWeek.weekEnd)}
              <IconChevronDown />
            </span>
          )}
        </div>
        <p className="v5-tr-stat-hero-val" style={{ margin: '4px 0 6px' }}>
          {totalLabel.num}{' '}
          <span>
            {totalLabel.unit}
          </span>
        </p>

        {weeks.length > 0 && (
          <div className="v5-tr-col-chart" role="img" aria-label="Six-week workout chart">
            {weeks.map((w, idx) => {
              const val = valueForWeek(w)
              const hPct = Math.max(18, Math.round((val / maxWeekVal) * 100))
              const isCurrent = idx === weeks.length - 1
              return (
                <div key={w.weekStart} className="v5-tr-col-wrap">
                  <div className="v5-tr-col-track">
                    <div
                      className={`v5-tr-col-bar ${isCurrent ? 'is-current' : ''}`.trim()}
                      style={{ height: `${hPct}%` }}
                    />
                  </div>
                  <span className={`v5-tr-col-label ${isCurrent ? 'is-current' : ''}`.trim()}>
                    {formatWeekTick(w.weekStart)}
                  </span>
                </div>
              )
            })}
          </div>
        )}
      </section>

      <div className="v5-tr-section-head">
        <h2>Recent workouts</h2>
        <button type="button" className="v5-tr-section-link" aria-label="Filter workouts">
          Filter
          <IconFilterBars />
        </button>
      </div>

      {historyQuery.isLoading && <p className="v5-tr-row-sub">Loading history…</p>}
      {historyQuery.isError && (
        <div role="alert" className="v5-tr-card v5-tr-card--padded">
          <p className="error">Could not load workout history.</p>
          <button
            type="button"
            className="btn btn-secondary btn-compact"
            onClick={() => void historyQuery.refetch()}
          >
            Try again
          </button>
        </div>
      )}

      {!historyQuery.isLoading && !historyQuery.isError && items.length === 0 && (
        <section className="v5-tr-card v5-tr-card--padded">
          <p className="v5-tr-row-sub" style={{ margin: 0 }}>No finished workouts recorded yet.</p>
        </section>
      )}

      {!historyQuery.isError && items.length > 0 && (
        <>
          <div className="v5-tr-card">
            {items.map((item) => {
              const thumb = item.firstExerciseId ? EXERCISE_ARTWORK[item.firstExerciseId] : null
              const durMin = Math.round(item.durationSec / 60)
              return (
                <Link
                  key={item.id}
                  to={`/training/summary/${item.id}`}
                  className="v5-tr-ex-row v5-tr-ex-row--hist"
                >
                  <span className="v5-exercise-thumb">
                    {thumb ? <img src={thumb} alt="" /> : <strong>{item.name.slice(0, 1)}</strong>}
                  </span>
                  <span className="v5-tr-row-copy">
                    <span className="v5-tr-row-title">{item.name}</span>
                    <span className="v5-tr-row-sub">
                      {formatHistoryDate(item.localDate, today)} · {durMin} min
                    </span>
                  </span>
                  <span style={{ fontSize: 13.5, fontWeight: 680, color: 'var(--v5-ink)', whiteSpace: 'nowrap' }}>
                    {formatKg(item.volumeKg)} kg
                  </span>
                  <IconChevronRight className="v5-tr-row-chevron" />
                </Link>
              )
            })}
          </div>
          {moreError && <p className="error" role="alert" style={{ marginTop: 10 }}>{moreError}</p>}
          {nextBefore && (
            <div style={{ textAlign: 'center', marginTop: 12 }}>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={loadingMore}
                onClick={() => void handleLoadMore()}
              >
                {loadingMore ? 'Loading…' : 'Load more'}
              </button>
            </div>
          )}
        </>
      )}
    </main>
  )
}
