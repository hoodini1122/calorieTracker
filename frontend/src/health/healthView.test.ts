import { describe, expect, it } from 'vitest'
import {
  REVOKED_BY_DELETION_SENTENCE,
  accessState,
  degradedCopy,
  formatMetric,
  healthConnectCta,
  setRevokedByDeletion,
} from './healthView'
import { HEALTH_CONNECT_PLAY_URL } from './healthConfig'

describe('formatMetric: null is empty, 0 is zero, a number is the number', () => {
  it('renders null as empty, never as zero', () => {
    expect(formatMetric(null)).toEqual({ kind: 'empty' })
    expect(formatMetric(undefined)).toEqual({ kind: 'empty' })
  })
  it('renders zero as zero', () => {
    expect(formatMetric(0, 'min')).toEqual({ kind: 'zero' })
  })
  it('renders a number with its unit', () => {
    expect(formatMetric(8000)).toEqual({ kind: 'value', text: '8,000' })
    expect(formatMetric(412.5, 'min')).toEqual({ kind: 'value', text: '412.5 min' })
  })
})

describe('accessState: each degraded state is its own', () => {
  const ok = { runtime: 'ok' as const, permission: 'GRANTED' as const }
  it.each([
    ['not_native', { kind: 'not_native' }],
    ['unsupported', { kind: 'unsupported' }],
    ['install_required', { kind: 'install_required' }],
    ['update_required', { kind: 'update_required' }],
  ] as const)('%s is rendered as its own state', (availability, expected) => {
    expect(accessState({ ...ok, availability })).toEqual(expected)
  })
  it('available with a granted type shows data (no degraded state)', () => {
    expect(accessState({ ...ok, availability: 'available' })).toBeNull()
  })
  it('a denied type degrades its own card, not zeros', () => {
    expect(accessState({ runtime: 'ok', availability: 'available', permission: 'DENIED' })).toEqual({ kind: 'denied' })
  })
  it('runtime_unsupported wins over everything else', () => {
    expect(accessState({ runtime: 'runtime_unsupported', availability: 'available', permission: 'GRANTED' })).toEqual({
      kind: 'runtime_unsupported',
    })
  })
})

describe('call to action and copy', () => {
  it('update_required links to the Health Connect Play listing', () => {
    expect(healthConnectCta({ kind: 'update_required' })).toEqual({
      label: 'Update Health Connect',
      href: HEALTH_CONNECT_PLAY_URL,
    })
  })
  it('install_required offers the install call to action', () => {
    expect(healthConnectCta({ kind: 'install_required' })?.label).toBe('Install Health Connect')
  })
  it('a denied card explains the deletion only while a deletion-driven revoke is outstanding', () => {
    setRevokedByDeletion(false)
    expect(degradedCopy({ kind: 'denied' })).not.toContain(REVOKED_BY_DELETION_SENTENCE)

    setRevokedByDeletion(true)
    expect(degradedCopy({ kind: 'denied' })).toContain(REVOKED_BY_DELETION_SENTENCE)
    expect(degradedCopy({ kind: 'denied' })).toContain('Allow this type in Health Connect')

    setRevokedByDeletion(false)
  })

  it('the explanation names the deletion, the app-wide removal and the next sign-in, and has no digit', () => {
    expect(REVOKED_BY_DELETION_SENTENCE).toMatch(/deleted on this device/)
    expect(REVOKED_BY_DELETION_SENTENCE).toMatch(/for everyone on it/)
    expect(REVOKED_BY_DELETION_SENTENCE).toMatch(/whoever signs in next grants it again/)
    expect(REVOKED_BY_DELETION_SENTENCE).not.toMatch(/\d/)
  })

  it('degraded copy never contains a digit, so no value can leak into it', () => {
    for (const kind of ['denied', 'install_required', 'update_required', 'unsupported', 'not_native', 'runtime_unsupported'] as const) {
      expect(degradedCopy({ kind })).not.toMatch(/\d/)
    }
  })
})
