import { describe, expect, it, vi } from 'vitest'
import {
  NOT_SIGNED_IN_MESSAGE,
  NOT_STARTED_MESSAGE,
  confirmationMatches,
  deleteAccount,
  type DeleteAccountDeps,
} from './deleteAccount'

function deps(overrides: Partial<DeleteAccountDeps> = {}) {
  const calls: string[] = []
  const value: DeleteAccountDeps = {
    currentSub: () => 'user-a',
    requestDeletion: vi.fn(async () => {
      calls.push('requestDeletion')
    }),
    resetLocalHealthState: vi.fn(async (sub: string) => {
      calls.push(`reset:${sub}`)
    }),
    clearTokens: vi.fn(async () => {
      calls.push('clearTokens')
    }),
    clearQueries: vi.fn(() => {
      calls.push('clearQueries')
    }),
    navigateToDeleted: vi.fn(() => {
      calls.push('navigate')
    }),
    ...overrides,
  }
  return { value, calls }
}

describe('the typed confirmation', () => {
  it('matches only the exact word, case-sensitively', () => {
    expect(confirmationMatches('DELETE')).toBe(true)
    expect(confirmationMatches('delete')).toBe(false)
    expect(confirmationMatches(' DELETE')).toBe(false)
    expect(confirmationMatches('DELETE ')).toBe(false)
    expect(confirmationMatches('')).toBe(false)
  })
})

describe('the deletion flow', () => {
  it('on 202: reads the id first, resets this user, clears tokens and the query cache, then leaves', async () => {
    const { value, calls } = deps()

    const result = await deleteAccount(value)

    expect(result).toEqual({ ok: true, localResetFailed: false })
    expect(calls).toEqual(['requestDeletion', 'reset:user-a', 'clearTokens', 'clearQueries', 'navigate'])
  })

  it('when the server refuses or cannot be reached: nothing local is touched and the user stays signed in', async () => {
    const { value, calls } = deps({
      requestDeletion: vi.fn(async () => {
        throw new Error('503')
      }),
    })

    const result = await deleteAccount(value)

    expect(result).toEqual({ ok: false, message: NOT_STARTED_MESSAGE })
    expect(calls).toEqual([])
    expect(value.resetLocalHealthState).not.toHaveBeenCalled()
    expect(value.clearTokens).not.toHaveBeenCalled()
    expect(value.navigateToDeleted).not.toHaveBeenCalled()
  })

  it('when no one is signed in: refuses before any request is made', async () => {
    const { value } = deps({ currentSub: () => null })

    const result = await deleteAccount(value)

    expect(result).toEqual({ ok: false, message: NOT_SIGNED_IN_MESSAGE })
    expect(value.requestDeletion).not.toHaveBeenCalled()
  })

  it('when the server accepted but the local reset throws: still signs out, and reports the local failure', async () => {
    const { value, calls } = deps({
      resetLocalHealthState: vi.fn(async () => {
        throw new Error('storage unavailable')
      }),
    })

    const result = await deleteAccount(value)

    expect(result).toEqual({ ok: true, localResetFailed: true })
    expect(calls).toEqual(['requestDeletion', 'clearTokens', 'clearQueries', 'navigate'])
  })
})
