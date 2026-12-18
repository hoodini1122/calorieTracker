import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { PRIVACY_POLICY_URL } from '../../health/healthConfig'
import { healthConnectCta, degradedCopy, accessState, type CardState } from '../../health/healthView'
import { useHealthAccess } from '../../health/useHealthAccess'
import {
  cancelHealthSync,
  connectHealthPermissions,
  eraseHealthData,
  requestHealthSync,
  subscribeHealthSync,
  type HealthSyncProgress,
} from '../../health/healthSyncRuntime'
import type { PassResult } from '../../health/syncHealth'
import { SettingsSectionShell } from './SettingsSectionShell'

/** Plain-language summary of a finished pass. Counts only; no values, ids or tokens. */
export function summarizePass(result: PassResult): string {
  const outcomes = Object.values(result.types)
  if (result.runtime === 'runtime_unsupported') return 'Health sync is unavailable on this device.'
  if (outcomes.some((o) => o?.status === 'busy')) return 'Another sync is running. It will retry on the next resume.'
  if (outcomes.some((o) => o?.status === 'unsupported')) return 'Health sync is unavailable on this device.'
  const failed = outcomes.filter((o) => o?.status === 'failed').length
  const synced = outcomes.filter((o) => o?.status === 'synced').length
  if (failed > 0) return `Synced ${synced} type${synced === 1 ? '' : 's'}; ${failed} failed. It will retry.`
  if (synced === 0) return 'Nothing new to sync.'
  return `Synced ${synced} type${synced === 1 ? '' : 's'}.`
}

export function progressText(progress: HealthSyncProgress): string | null {
  if (progress.state !== 'running') return null
  const detail = progress.detail
  if (detail?.state === 'queued') return `Waiting for another sync to finish (position ${detail.position}).`
  if (detail?.state === 'page') return `Syncing: ${detail.pages} page${detail.pages === 1 ? '' : 's'} so far.`
  return 'Syncing…'
}

export default function SettingsHealthSection() {
  const queryClient = useQueryClient()
  const access = useHealthAccess()
  const [progress, setProgress] = useState<HealthSyncProgress>({ state: 'idle' })
  const [lastResult, setLastResult] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [erasing, setErasing] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  useEffect(() => {
    return subscribeHealthSync((next) => {
      setProgress(next)
      if (next.state === 'done') {
        setLastResult(summarizePass(next.result))
        void queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey[0] ?? '') === 'health' })
      }
    })
  }, [queryClient])

  const running = progress.state === 'running'
  const runtimeState: CardState | null = accessState({
    availability: access.data?.availability ?? null,
    runtime: access.data?.runtime ?? 'ok',
    permission: undefined,
  })
  const cta = runtimeState ? healthConnectCta(runtimeState) : null
  const degraded = runtimeState ? degradedCopy(runtimeState) : null

  async function connect() {
    setMessage(null)
    try {
      await connectHealthPermissions()
      await queryClient.invalidateQueries({ queryKey: ['health'] })
    } catch {
      setMessage('Could not open the Health Connect permission request. Try again.')
    }
  }

  function syncNow() {
    setMessage(null)
    const pass = requestHealthSync({ force: true })
    if (pass === null) setMessage('A sync ran recently. It will run again automatically.')
  }

  async function erase() {
    setErasing(true)
    setMessage(null)
    try {
      await eraseHealthData()
      setConfirming(false)
      setLastResult(null)
      setMessage('Your health data was erased from our servers.')
      await queryClient.invalidateQueries({ queryKey: ['health'] })
    } catch {
      setMessage('Erase failed. Nothing was deleted on this device. Try again.')
    } finally {
      setErasing(false)
    }
  }

  return (
    <SettingsSectionShell
      title="Health"
      description="Health Connect on this phone and what NutriTrack syncs to your account."
    >
      {degraded && <p className="error">{degraded}</p>}
      {cta && (
        <p>
          <a className="button-secondary" href={cta.href} target="_blank" rel="noreferrer">
            {cta.label}
          </a>
        </p>
      )}

      <section aria-label="Permissions">
        <button type="button" className="button-secondary" onClick={() => void connect()} disabled={!!degraded}>
          Connect or change permissions
        </button>
      </section>

      <section aria-label="Sync">
        <p className="product-meta">
          {running ? progressText(progress) : lastResult ?? 'Syncs when you open the app, at most every 15 minutes.'}
        </p>
        {running ? (
          <button type="button" className="button-secondary" onClick={() => cancelHealthSync()}>
            Cancel sync
          </button>
        ) : (
          <button type="button" className="button-secondary" onClick={syncNow} disabled={!!degraded}>
            Sync now
          </button>
        )}
      </section>

      <section aria-label="Privacy">
        {PRIVACY_POLICY_URL ? (
          <a href={PRIVACY_POLICY_URL} target="_blank" rel="noreferrer">
            Privacy policy
          </a>
        ) : (
          <p className="product-meta">The privacy policy link is not available yet.</p>
        )}
      </section>

      <section aria-label="Erase health data">
        <h3>Erase my health data</h3>
        {!confirming ? (
          <button type="button" className="button-danger" onClick={() => setConfirming(true)} disabled={erasing}>
            Erase my health data
          </button>
        ) : (
          <div role="alertdialog" aria-label="Confirm erase">
            <p>
              This permanently deletes every health record NutriTrack holds for your account on our servers. It
              cannot be undone. Your data in Health Connect on this phone is not changed.
            </p>
            <button type="button" className="button-danger" onClick={() => void erase()} disabled={erasing}>
              Yes, erase my health data
            </button>{' '}
            <button type="button" className="button-secondary" onClick={() => setConfirming(false)} disabled={erasing}>
              Cancel
            </button>
          </div>
        )}
      </section>

      {message && <p className="product-meta">{message}</p>}
    </SettingsSectionShell>
  )
}
