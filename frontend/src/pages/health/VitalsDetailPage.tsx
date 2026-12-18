import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { fetchLatestVitals } from '../../api/client'
import { formatMetric, type CardState } from '../../health/healthView'
import { useHealthAccess, typeAccessState } from '../../health/useHealthAccess'
import type { HcType } from '../../platform/healthConnect'
import { HealthCard } from './HealthCard'

/** The latest reading per vital type. A missing type is "no data"; a null value is empty, never zero. */
const VITALS: Array<{ type: HcType; recordType: string; title: string; unit: string }> = [
  { type: 'RESTING_HEART_RATE', recordType: 'RESTING_HEART_RATE', title: 'Resting heart rate', unit: 'bpm' },
  { type: 'HRV_RMSSD', recordType: 'HRV_RMSSD', title: 'Heart rate variability', unit: 'ms' },
  { type: 'OXYGEN_SATURATION', recordType: 'OXYGEN_SATURATION', title: 'Blood oxygen', unit: '%' },
  { type: 'RESPIRATORY_RATE', recordType: 'RESPIRATORY_RATE', title: 'Respiratory rate', unit: 'breaths/min' },
  { type: 'BODY_TEMPERATURE', recordType: 'BODY_TEMPERATURE', title: 'Body temperature', unit: '°C' },
]

export default function VitalsDetailPage() {
  const access = useHealthAccess()
  const vitalsQuery = useQuery({
    queryKey: ['health', 'vitals', 'latest'],
    queryFn: fetchLatestVitals,
  })

  return (
    <main className="mobile-page health-page">
      <div className="diary-header">
        <div>
          <p className="sheet-kicker">Health</p>
          <h2>Vitals</h2>
          <p className="product-meta">The most recent reading for each type.</p>
        </div>
        <Link to="/health">Back</Link>
      </div>

      {vitalsQuery.isLoading && <p>Loading…</p>}
      {vitalsQuery.error && <p className="error">Could not load vitals. Try again.</p>}
      {VITALS.map((vital) => {
        const degraded = typeAccessState(access.data, vital.type)
        const item = vitalsQuery.data?.find((v) => v.recordType === vital.recordType)
        const state: CardState = degraded ?? formatMetric(item?.value ?? null, vital.unit)
        return (
          <HealthCard key={vital.type} title={vital.title} state={state} emptyText="No reading recorded yet.">
            {item && !degraded && <p className="product-meta">Latest reading from your device.</p>}
          </HealthCard>
        )
      })}
    </main>
  )
}
