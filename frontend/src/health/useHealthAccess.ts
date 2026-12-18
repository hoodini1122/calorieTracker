import { useQuery } from '@tanstack/react-query'
import * as hc from '../platform/healthConnect'
import { durableLockSupported } from '../platform/healthDurableLock'
import { accessState, type CardState } from './healthView'

/**
 * What this device can show: availability and per-type permissions, read from the facade. The runtime
 * check does not start a sync; it only reports whether this WebView can lock at all.
 */
export interface HealthAccess {
  availability: hc.HcAvailability | null
  runtime: 'ok' | 'runtime_unsupported'
  permissions: hc.HcPermissions | null
}

export function useHealthAccess() {
  const query = useQuery({
    queryKey: ['health', 'access'],
    queryFn: async (): Promise<HealthAccess> => {
      const runtime = durableLockSupported() ? ('ok' as const) : ('runtime_unsupported' as const)
      if (runtime === 'runtime_unsupported') {
        return { availability: null, runtime, permissions: null }
      }
      const [status, permissions] = await Promise.all([hc.getStatus(), hc.getPermissions()])
      return { availability: status.availability, runtime, permissions }
    },
  })
  return query
}

/**
 * The degraded state for a type's card, or null when the card may show data.
 *
 * In a browser (`not_native`) there is no Health Connect to gate on, so the cards read the data already
 * synced to the account from the Android app. On a phone the availability and per-type permission rules
 * apply unchanged.
 */
export function typeAccessState(access: HealthAccess | undefined, type: hc.HcType): CardState | null {
  if (!access) return { kind: 'loading' }
  if (access.availability === 'not_native') return null
  return accessState({
    availability: access.availability,
    runtime: access.runtime,
    permission: access.permissions?.[type],
  })
}
