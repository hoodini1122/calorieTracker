import { useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { isNativePlatform } from '../platform/native'
import { isLoggedIn } from '../auth/tokenStorage'
import { requestHealthSync } from './healthSyncRuntime'

/**
 * Starts a health sync pass on app start and whenever the app becomes visible again. Renders nothing.
 * Passes are throttled (15 minutes) and never overlap. Afterwards the health query keys are invalidated,
 * so views refetch once the data has landed. Web and logged-out sessions do nothing.
 */
export default function HealthSyncOnResume() {
  const queryClient = useQueryClient()

  useEffect(() => {
    if (!isNativePlatform() || !isLoggedIn()) return
    const run = (force = false) => {
      const pass = requestHealthSync({ force })
      pass?.then(() => {
        void queryClient.invalidateQueries({
          predicate: (q) => String(q.queryKey[0] ?? '').startsWith('health'),
        })
      })
    }
    run()
    const onVisible = () => {
      if (document.visibilityState === 'visible') run()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [queryClient])

  return null
}
