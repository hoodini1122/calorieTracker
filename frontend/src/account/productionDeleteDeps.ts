import type { QueryClient } from '@tanstack/react-query'
import { AccountDeletionRefused, requestAccountDeletion } from '../api/client'
import { clearTokens, currentSub } from '../auth/tokenStorage'
import { clearPendingLocalReset, setPendingLocalReset } from '../health/pendingStore'
import { resetLocalHealthState } from '../health/healthSyncRuntime'
import type { DeleteAccountDeps } from './deleteAccount'

/** The query that tells the public page the local reset did not complete. */
export const LOCAL_RESET_INCOMPLETE_QUERY = 'local=incomplete'

/** The real dependencies of the deletion flow. The same local reset path is used by every caller. */
export function productionDeleteDeps(navigate: (to: string) => void, queryClient: QueryClient): DeleteAccountDeps {
  return {
    currentSub,
    markIntent: (sub) => setPendingLocalReset(sub, 'intent'),
    requestDeletion: requestAccountDeletion,
    clearPending: clearPendingLocalReset,
    markAccepted: (sub) => setPendingLocalReset(sub, 'accepted'),
    resetLocalHealthState,
    clearTokens,
    clearQueries: () => queryClient.clear(),
    navigateToDeleted: ({ localResetComplete }) =>
      navigate(localResetComplete ? '/account-deleted' : `/account-deleted?${LOCAL_RESET_INCOMPLETE_QUERY}`),
    isRefusal: (error) => error instanceof AccountDeletionRefused,
  }
}
