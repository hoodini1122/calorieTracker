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
    markLocalResetPending: vi.fn(async (sub: string) => {
      calls.push(`mark:${sub}`)
    }),
    resetLocalHealthState: vi.fn(async (sub: string) => {
      calls.push(`reset:${sub}`)
    }),
    clearLocalResetPending: vi.fn(async () => {
      calls.push('clearMark')
    }),
    clearTokens: vi.fn(async () => {
      calls.push('clearTokens')
    }),
    clearQueries: vi.fn(() => {
      calls.push('clearQueries')
    }),
    navigateToDeleted: vi.fn((outcome: { localResetComplete: boolean }) => {
      calls.push(`navigate:${outcome.localResetComplete}`)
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
  it('on 202: marks the reset owed, resets this user, clears the mark, clears tokens and the cache, then leaves', async () => {
    const { value, calls } = deps()

    const result = await deleteAccount(value)

    expect(result).toEqual({ ok: true, localResetComplete: true })
    expect(calls).toEqual([
      'requestDeletion',
      'mark:user-a',
      'reset:user-a',
      'clearMark',
      'clearTokens',
      'clearQueries',
      'navigate:true',
    ])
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
    expect(value.markLocalResetPending).not.toHaveBeenCalled()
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

  it('when the local reset does not complete: signs out, keeps the mark, and leaves saying so', async () => {
    const { value, calls } = deps({
      resetLocalHealthState: vi.fn(async () => {
        throw new Error('a pass in another window did not finish')
      }),
    })

    const result = await deleteAccount(value)

    expect(result).toEqual({ ok: true, localResetComplete: false })
    // The mark is not cleared, so the next app open finishes the reset.
    expect(value.clearLocalResetPending).not.toHaveBeenCalled()
    expect(calls).toEqual([
      'requestDeletion',
      'mark:user-a',
      'clearTokens',
      'clearQueries',
      'navigate:false',
    ])
  })

  it('when the mark cannot be written: the reset is not attempted, and the page says the reset did not complete', async () => {
    const { value } = deps({
      markLocalResetPending: vi.fn(async () => {
        throw new Error('storage unavailable')
      }),
    })

    const result = await deleteAccount(value)

    expect(result).toEqual({ ok: true, localResetComplete: false })
    expect(value.resetLocalHealthState).not.toHaveBeenCalled()
    expect(value.navigateToDeleted).toHaveBeenCalledWith({ localResetComplete: false })
  })
})
