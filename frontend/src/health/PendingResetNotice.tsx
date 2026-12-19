import { useEffect, useState } from 'react'
import {
  retryPendingLocalReset,
  subscribePendingResetStatus,
  type PendingResetStatus,
} from './healthSyncRuntime'

/**
 * Shown only when the cleanup after an account deletion failed on this device. Health sync stays paused until the
 * cleanup completes. The user can try again here; if that does not work, clearing the app's data finishes the cleanup.
 */
export default function PendingResetNotice() {
  const [status, setStatus] = useState<PendingResetStatus>('idle')
  useEffect(() => subscribePendingResetStatus(setStatus), [])

  if (status !== 'failed') return null
  return (
    <section className="dashboard-card" role="alert">
      <p>
        The cleanup after your account deletion did not finish on this device. Health sync is paused until it does.
      </p>
      <button className="btn btn-secondary" type="button" onClick={() => void retryPendingLocalReset()}>
        Try the cleanup again
      </button>
      <p>
        If that does not work, clearing this app&apos;s data finishes the cleanup. On Android, open the app&apos;s settings,
        choose Storage, then Clear data. On the web, clear this site&apos;s data in your browser settings.
      </p>
    </section>
  )
}
