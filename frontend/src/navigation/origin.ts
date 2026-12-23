import { useCallback, useEffect } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

export interface OriginState {
  originPath?: string
  originDate?: string
  originScrollY?: number
}

const scrollMemory = new Map<string, number>()

export function saveScrollPosition(pathKey: string, scrollY?: number): void {
  if (typeof window === 'undefined') return
  const y = scrollY ?? window.scrollY
  if (Number.isFinite(y) && y >= 0) {
    scrollMemory.set(pathKey, y)
  }
}

export function getSavedScrollPosition(pathKey: string): number | null {
  return scrollMemory.has(pathKey) ? (scrollMemory.get(pathKey) ?? null) : null
}

export function buildOriginState(
  originPath: string,
  opts?: { originDate?: string; originScrollY?: number },
): OriginState {
  // Note: actual scroll is captured at click/unmount time via saveScrollPosition / captureScrollOnClick
  // rather than relying on render-time window.scrollY.
  return {
    originPath,
    originDate: opts?.originDate,
    originScrollY: opts?.originScrollY,
  }
}

export function useRestoreScroll(pathKey: string, explicitY?: number | null): void {
  useEffect(() => {
    const target = explicitY ?? getSavedScrollPosition(pathKey)
    if (target == null || typeof window === 'undefined' || typeof window.scrollTo !== 'function') {
      return
    }
    const raf = window.requestAnimationFrame(() => {
      try {
        window.scrollTo(0, target)
      } catch {
        // jsdom does not implement window.scrollTo
      }
    })
    return () => window.cancelAnimationFrame(raf)
  }, [pathKey, explicitY])

  useEffect(() => {
    return () => {
      saveScrollPosition(pathKey)
    }
  }, [pathKey])
}

export function useOriginBack(fallbackTo: string) {
  const navigate = useNavigate()
  const location = useLocation()

  return useCallback(() => {
    const historyIdx =
      typeof window !== 'undefined' &&
      window.history.state &&
      typeof window.history.state.idx === 'number'
        ? (window.history.state.idx as number)
        : 0

    // Prefer popping history when React Router has a previous entry in this session,
    // preventing push loops (e.g. Sleep -> Breakdown -> Back -> Back -> Health).
    if (historyIdx > 0) {
      navigate(-1)
      return
    }

    const state = (location.state ?? null) as OriginState | null
    if (state?.originPath) {
      navigate(state.originPath, {
        replace: true,
        state: {
          restoreDate: state.originDate,
          restoreScrollY: state.originScrollY ?? getSavedScrollPosition(state.originPath) ?? undefined,
        },
      })
      return
    }

    navigate(fallbackTo, { replace: true })
  }, [fallbackTo, location.state, navigate])
}
