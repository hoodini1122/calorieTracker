import { useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { isNativePlatform } from '../platform/native'
import { isLoggedIn } from '../auth/tokenStorage'
import { requestHealthSync } from './healthSyncRuntime'
import { MIN_PASS_INTERVAL_MS } from './syncHealth'

/**
 * Starts a health sync pass on app start, whenever the app becomes visible again, and every 30 seconds while
 * the app is open and visible. Renders nothing. Passes are throttled (30 seconds) and never overlap. Afterwards
 * the health query keys are invalidated, so views refetch once the data has landed. Web and logged-out sessions
 * do nothing.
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
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') run()
    }, MIN_PASS_INTERVAL_MS)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.clearInterval(intervalId)
    }
  }, [queryClient])

  return null
}
