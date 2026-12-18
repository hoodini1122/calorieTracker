import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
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
  if (outcomes.some((o) => o?.status === 'cancelled')) return 'Sync cancelled — progress saved, it will continue next time.'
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

/** The erase copy: the dashboard stays empty, and deleted days are not re-imported. */
export const ERASE_COPY =
  'This permanently deletes every health record NutriTrack holds for your account on our servers. It cannot be undone. Your data in Health Connect on this phone is not changed. After erasing, the dashboard stays empty. We do not re-import what was deleted: days you erased are not sent back. Data recorded after the erase appears as it arrives. Erased records are not re-imported from this phone: after an erase, this phone sends only data from the erase point forward. A reinstall, or another device, may bring recent data back, because the server keeps no record of the erase for them.'

export default function SettingsHealthSection() {
  const queryClient = useQueryClient()
  const access = useHealthAccess()
  const [progress, setProgress] = useState<HealthSyncProgress>({ state: 'idle' })
  const [lastResult, setLastResult] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [erasing, setErasing] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const eraseTrigger = useRef<HTMLButtonElement>(null)
  const eraseCancel = useRef<HTMLButtonElement>(null)
  const eraseDialog = useRef<HTMLDivElement>(null)
  const wasConfirming = useRef(false)

  useEffect(() => {
    return subscribeHealthSync((next) => {
      setProgress(next)
      if (next.state === 'done') {
        setLastResult(summarizePass(next.result))
        void queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey[0] ?? '') === 'health' })
      }
    })
  }, [queryClient])

  // Focus moves into the dialog when it opens (on Cancel, the safe choice) and returns to its trigger when
  // it closes, however it closes.
  useEffect(() => {
    if (confirming) {
      wasConfirming.current = true
      eraseCancel.current?.focus()
      return
    }
    if (wasConfirming.current) {
      wasConfirming.current = false
      eraseTrigger.current?.focus()
    }
  }, [confirming])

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
      // Drop every cached health value, so no stale number can show after the erase. The next visit
      // fetches from the server, which now holds nothing. Nothing here triggers a sync or re-import.
      queryClient.removeQueries({ queryKey: ['health'] })
      setMessage('Your health data was erased from our servers.')
    } catch {
      setMessage('Erase failed. Nothing was deleted on this device. Try again.')
    } finally {
      setErasing(false)
    }
  }

  /** Escape closes; Tab stays inside the dialog. Background content is not made inert, only keys are trapped. */
  function onDialogKey(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.preventDefault()
      if (!erasing) setConfirming(false)
      return
    }
    if (event.key !== 'Tab') return
    const items = Array.from(eraseDialog.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])
    const first = items[0]
    const last = items[items.length - 1]
    if (!first || !last) return
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first.focus()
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
          <button
            ref={eraseTrigger}
            type="button"
            className="button-danger"
            onClick={() => setConfirming(true)}
            disabled={erasing}
          >
            Erase my health data
          </button>
        ) : (
          <div ref={eraseDialog} role="alertdialog" aria-modal="true" aria-label="Confirm erase" onKeyDown={onDialogKey}>
            <p>{ERASE_COPY}</p>
            <button type="button" className="button-danger" onClick={() => void erase()} disabled={erasing}>
              Yes, erase my health data
            </button>{' '}
            <button
              ref={eraseCancel}
              type="button"
              className="button-secondary"
              onClick={() => setConfirming(false)}
              disabled={erasing}
            >
              Cancel
            </button>
          </div>
        )}
      </section>

      {message && <p className="product-meta">{message}</p>}
    </SettingsSectionShell>
  )
}
