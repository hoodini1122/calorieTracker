/**
 * The account deletion flow, on the device. The server records the request first; only then does the device reset its
 * local state, sign out and leave for the public page. Every dependency is passed in, so the order and the failure
 * rules are tested directly.
 *
 * Failure rules:
 * - the server refuses or cannot be reached: nothing local is touched and the user stays signed in;
 * - the server accepted, but the local reset throws: the account is already locked, so the device still signs out and
 *   reports the local failure, rather than leaving a signed-in device for an account that is being deleted.
 */

export const DELETE_CONFIRMATION = 'DELETE'

export const NOT_STARTED_MESSAGE = 'Deletion was not started. Nothing was deleted. Try again.'
export const NOT_SIGNED_IN_MESSAGE = 'You are not signed in.'

export interface DeleteAccountDeps {
  /** The signed-in user's id, read before anything is cleared. Null when no one is signed in. */
  currentSub: () => string | null
  /** Asks the server to delete. Resolves on 202; rejects otherwise, with nothing deleted. */
  requestDeletion: () => Promise<void>
  /** The local reset (see healthSyncRuntime.resetLocalHealthState). */
  resetLocalHealthState: (sub: string) => Promise<void>
  clearTokens: () => Promise<void>
  clearQueries: () => void
  /** Leaves for the public /account-deleted page. */
  navigateToDeleted: () => void
}

export type DeleteAccountResult =
  | { ok: true; localResetFailed: boolean }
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

  let localResetFailed = false
  try {
    await deps.resetLocalHealthState(sub)
  } catch {
    localResetFailed = true
  }
  await deps.clearTokens()
  deps.clearQueries()
  deps.navigateToDeleted()
  return { ok: true, localResetFailed }
}
