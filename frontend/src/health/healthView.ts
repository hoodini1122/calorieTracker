import type { HcAvailability, HcPermissionState } from '../platform/healthConnect'
import { HEALTH_CONNECT_PLAY_URL } from './healthConfig'

/**
 * The view model for the health screens. Pure functions, so the rules are tested without rendering.
 *
 * The rules that matter:
 * - null means "no data" and renders the empty state ("—"). Zero means zero ("0"). A number renders the
 *   number. A stale number is never shown in place of a null.
 * - Each card decides its own state from the availability, the runtime and its type's permission. A
 *   degraded state never shows a data card that implies data exists.
 */

/** The state of one card. Only `value`, `zero` and `empty` show data-related content. */
export type CardState =
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'value'; text: string }
  | { kind: 'zero' }
  | { kind: 'empty' }
  | { kind: 'denied' }
  | { kind: 'install_required' }
  | { kind: 'update_required' }
  | { kind: 'unsupported' }
  | { kind: 'not_native' }
  | { kind: 'runtime_unsupported' }

export interface AccessInput {
  /** The Health Connect availability, or null when the runtime cannot lock (nothing was checked). */
  availability: HcAvailability | null
  runtime: 'ok' | 'runtime_unsupported'
  permission: HcPermissionState | undefined
}

/** A degraded state for the whole access picture, or null when data may be shown. */
export function accessState(input: AccessInput): CardState | null {
  if (input.runtime === 'runtime_unsupported') return { kind: 'runtime_unsupported' }
  switch (input.availability) {
    case 'not_native':
      return { kind: 'not_native' }
    case 'unsupported':
      return { kind: 'unsupported' }
    case 'install_required':
      return { kind: 'install_required' }
    case 'update_required':
      return { kind: 'update_required' }
    case null:
      return { kind: 'loading' }
    default:
      break
  }
  if (input.permission === 'DENIED') return { kind: 'denied' }
  return null
}

/** Renders one metric value. null is empty, 0 is zero, and a number is the number. */
export function formatMetric(value: number | null | undefined, unit = ''): CardState {
  if (value === null || value === undefined) return { kind: 'empty' }
  if (value === 0) return { kind: 'zero' }
  const number = new Intl.NumberFormat('en', { maximumFractionDigits: 1 }).format(value)
  return { kind: 'value', text: unit ? `${number} ${unit}` : number }
}

/** The call to action for the two install and update states. */
export function healthConnectCta(state: CardState): { label: string; href: string } | null {
  if (state.kind === 'install_required') {
    return { label: 'Install Health Connect', href: HEALTH_CONNECT_PLAY_URL }
  }
  if (state.kind === 'update_required') {
    return { label: 'Update Health Connect', href: HEALTH_CONNECT_PLAY_URL }
  }
  return null
}

/**
 * Set while a NutriTrack account deletion on this device has revoked the Health Connect access and nobody has granted
 * it again yet. Held here so the copy function stays pure; the runtime sets it and loads it on open.
 */
let revokedByDeletion = false
export function setRevokedByDeletion(value: boolean): void {
  revokedByDeletion = value
}

/** One sentence, shown only while the deletion-driven revoke is outstanding. It says what the user will see and why. */
export const REVOKED_BY_DELETION_SENTENCE =
  'After a NutriTrack account is deleted on this device, Health Connect access is removed for everyone on it, and whoever signs in next grants it again.'

/** Short user-facing copy per degraded state. No health values, ids or tokens appear here. */
export function degradedCopy(state: CardState): string | null {
  switch (state.kind) {
    case 'denied':
      return revokedByDeletion
        ? `Not shared. Allow this type in Health Connect to see it here. ${REVOKED_BY_DELETION_SENTENCE}`
        : 'Not shared. Allow this type in Health Connect to see it here.'
    case 'install_required':
      return 'Health Connect is not installed on this phone.'
    case 'update_required':
      return 'Health Connect needs an update before NutriTrack can read it.'
    case 'unsupported':
      return 'Health Connect is not available on this phone.'
    case 'not_native':
      return 'Health data is available in the NutriTrack Android app.'
    case 'runtime_unsupported':
      return 'Health sync is unavailable on this device: its WebView cannot lock. Update Android System WebView.'
    default:
      return null
  }
}

/**
 * The state of one card from its query. A failed fetch is `error`, which is never the empty state: a
 * failed read is not a day with no data.
 */
export function queryCardState(
  query: { isLoading: boolean; isError: boolean },
  ok: () => CardState,
): CardState {
  if (query.isLoading) return { kind: 'loading' }
  if (query.isError) return { kind: 'error' }
  return ok()
}
