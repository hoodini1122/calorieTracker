import type { QueryClient } from '@tanstack/react-query'
import { requestAccountDeletion } from '../api/client'
import { clearTokens, currentSub } from '../auth/tokenStorage'
import { resetLocalHealthState } from '../health/healthSyncRuntime'
import type { DeleteAccountDeps } from './deleteAccount'

/** The real dependencies of the deletion flow. The same local reset path is used by every caller. */
export function productionDeleteDeps(navigate: (to: string) => void, queryClient: QueryClient): DeleteAccountDeps {
  return {
    currentSub,
    requestDeletion: requestAccountDeletion,
    resetLocalHealthState,
    clearTokens,
    clearQueries: () => queryClient.clear(),
    navigateToDeleted: () => navigate('/account-deleted'),
  }
}
