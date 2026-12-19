import { useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { confirmationMatches, deleteAccount, type DeleteAccountDeps } from './deleteAccount'

/** The dialog copy, exactly as the plan states it. */
export const DELETE_DIALOG_COPY =
  'Delete your NutriTrack account? This permanently deletes your profile, goals, weight log, food diary, water log, ' +
  'health data and feedback from our servers. It cannot be undone. Foods you submitted that were published to the ' +
  'shared catalogue stay there, without any link to you. Your data in Health Connect on this phone is not changed. ' +
  'Type DELETE to confirm.'

interface Props {
  deps: DeleteAccountDeps
  onClose: () => void
}

/**
 * Typed confirmation for account deletion. The confirm button is disabled until the field equals DELETE exactly, and
 * Enter cannot submit a mismatch. While the request runs the dialog is busy, so a double tap sends one request.
 */
export default function AccountDeletionDialog({ deps, onClose }: Props) {
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const cancel = useRef<HTMLButtonElement>(null)

  const canConfirm = confirmationMatches(typed) && !busy

  async function confirm() {
    if (!canConfirm) return
    setBusy(true)
    setMessage(null)
    const result = await deleteAccount(deps)
    if (!result.ok) {
      setBusy(false)
      setMessage(result.message)
    }
    // On success the flow has already navigated away; the dialog is no longer shown.
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void confirm()
  }

  function onKey(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape' && !busy) onClose()
  }

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="delete-account-title" onKeyDown={onKey} className="dashboard-card">
      <h3 id="delete-account-title">Delete account</h3>
      <p>{DELETE_DIALOG_COPY}</p>
      <form onSubmit={onSubmit}>
        <label>
          Type DELETE to confirm
          <input
            type="text"
            value={typed}
            autoComplete="off"
            onChange={(event) => setTyped(event.target.value)}
            disabled={busy}
          />
        </label>
        {busy && (
          <p role="status">
            Deleting. Clearing this device waits for any health sync running in another window of NutriTrack to finish, which
            can take a while after a long backfill.
          </p>
        )}
        {message && <p className="error" role="alert">{message}</p>}
        <div className="cta-row">
          <button ref={cancel} className="btn btn-secondary" type="button" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button className="btn btn-danger" type="submit" disabled={!canConfirm}>
            Delete my account
          </button>
        </div>
      </form>
    </div>
  )
}
