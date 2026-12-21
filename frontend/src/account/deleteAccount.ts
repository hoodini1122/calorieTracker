/**
 * The account deletion flow, on the device. The device records its intent before the request is sent, then asks the
 * server, then resets its local state and leaves for the public page. Every dependency is passed in, so the order and
 * the failure rules are tested directly.
 *
 * The marker has two states (see pendingStore.ts):
 * - `intent`, written before the DELETE is sent. A definitive refusal (4xx) removes it. Any unknown outcome (network
 *   failure, 5xx, or the app closing before the answer arrives) keeps it, because the server may have accepted.
 * - `accepted`, written when the server answered 202. The local reset is owed, and the next open of the app finishes it.
 *
 * Failure rules:
 * - refused: nothing deleted, marker removed, the user stays signed in;
 * - unknown: nothing is claimed; the user stays signed in and is told the outcome is not known; the intent marker stays;
 * - accepted, but the local reset did not complete: the device still signs out (the account is locked on the server),
 *   the `accepted` marker stays, and the page says plainly that this device may still hold health data.
 */

export const DELETE_CONFIRMATION = 'DELETE'

export const NOT_STARTED_MESSAGE = 'Deletion was not started. Nothing was deleted. Try again.'
export const UNKNOWN_OUTCOME_MESSAGE =
  'We could not confirm whether the deletion started. You are still signed in. Try again; if it had already started, your account is being deleted.'
export const NOT_SIGNED_IN_MESSAGE = 'You are not signed in.'

export interface DeleteAccountDeps {
  /** The signed-in user's id, read before anything is cleared. Null when no one is signed in. */
  currentSub: () => string | null
  /** Writes the `intent` marker. Must complete before the request is sent. */
  markIntent: (sub: string) => Promise<void>
  /**
   * Sends the request. Resolves on 202. Rejects with a refusal (AccountDeletionRefused) for a 4xx, or with any other
   * error when the outcome is unknown.
   */
  requestDeletion: () => Promise<void>
  /** Removes the marker: used on a definitive refusal, and after a completed reset. */
  clearPending: () => Promise<void>
  /** Writes the `accepted` marker, after the 202 and before the reset. */
  markAccepted: (sub: string) => Promise<void>
  /** The local reset (see healthSyncRuntime.resetLocalHealthState). */
  resetLocalHealthState: (sub: string) => Promise<void>
  clearTokens: () => Promise<void>
  clearQueries: () => void
  /** Leaves for the public /account-deleted page, saying whether the local reset completed. */
  navigateToDeleted: (outcome: { localResetComplete: boolean }) => void
  /** True when the rejection was a definitive refusal (a 4xx), so no deletion was accepted. */
  isRefusal: (error: unknown) => boolean
}

export type DeleteAccountResult =
  | { ok: true; localResetComplete: boolean }
  | { ok: false; message: string }

/** True only for the exact, case-sensitive confirmation. */
export function confirmationMatches(typed: string): boolean {
  return typed === DELETE_CONFIRMATION
}

export async function deleteAccount(deps: DeleteAccountDeps): Promise<DeleteAccountResult> {
  // Read the id first: the reset and the sign-out below clear the token it comes from.
  const sub = deps.currentSub()
  if (!sub) return { ok: false, message: NOT_SIGNED_IN_MESSAGE }

  // The intent is durable before anything is sent. If it cannot be written, nothing is sent.
  try {
    await deps.markIntent(sub)
  } catch {
    return { ok: false, message: NOT_STARTED_MESSAGE }
  }

  try {
    await deps.requestDeletion()
  } catch (error) {
    if (deps.isRefusal(error)) {
      await deps.clearPending()
      return { ok: false, message: NOT_STARTED_MESSAGE }
    }
    // Unknown: the marker stays, and nothing is cleared or revoked. The next sign-in of this user settles it.
    return { ok: false, message: UNKNOWN_OUTCOME_MESSAGE }
  }

  let localResetComplete = true
  try {
    await deps.markAccepted(sub)
    await deps.resetLocalHealthState(sub)
    await deps.clearPending()
  } catch {
    localResetComplete = false
  }
  await deps.clearTokens()
  deps.clearQueries()
  deps.navigateToDeleted({ localResetComplete })
  return { ok: true, localResetComplete }
}
