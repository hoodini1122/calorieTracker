/**
 * The account deletion flow, on the device. The server records the request first; only then does the device reset its
 * local state, sign out and leave for the public page. Every dependency is passed in, so the order and the failure
 * rules are tested directly.
 *
 * Failure rules:
 * - the server refuses or cannot be reached: nothing local is touched and the user stays signed in;
 * - the server accepted, but the local reset did not complete: the device still signs out (the account is already locked
 *   on the server), the marker stays so the next app open finishes the reset, and the page says plainly that this device
 *   may still hold health data.
 */

export const DELETE_CONFIRMATION = 'DELETE'

export const NOT_STARTED_MESSAGE = 'Deletion was not started. Nothing was deleted. Try again.'
export const NOT_SIGNED_IN_MESSAGE = 'You are not signed in.'

export interface DeleteAccountDeps {
  /** The signed-in user's id, read before anything is cleared. Null when no one is signed in. */
  currentSub: () => string | null
  /** Asks the server to delete. Resolves on 202; rejects otherwise, with nothing deleted. */
  requestDeletion: () => Promise<void>
  /** Writes the durable marker that a local reset is owed for this user (survives a closed browser). */
  markLocalResetPending: (sub: string) => Promise<void>
  /** The local reset (see healthSyncRuntime.resetLocalHealthState). */
  resetLocalHealthState: (sub: string) => Promise<void>
  /** Removes the marker. Called only when the reset completed. */
  clearLocalResetPending: () => Promise<void>
  clearTokens: () => Promise<void>
  clearQueries: () => void
  /** Leaves for the public /account-deleted page, saying whether the local reset completed. */
  navigateToDeleted: (outcome: { localResetComplete: boolean }) => void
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

  try {
    await deps.requestDeletion()
  } catch {
    return { ok: false, message: NOT_STARTED_MESSAGE }
  }

  let localResetComplete = true
  try {
    await deps.markLocalResetPending(sub)
    await deps.resetLocalHealthState(sub)
    await deps.clearLocalResetPending()
  } catch {
    localResetComplete = false
  }
  await deps.clearTokens()
  deps.clearQueries()
  deps.navigateToDeleted({ localResetComplete })
  return { ok: true, localResetComplete }
}
