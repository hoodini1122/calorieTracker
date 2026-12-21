import { describe, expect, it, vi } from 'vitest'
import {
  NOT_SIGNED_IN_MESSAGE,
  NOT_STARTED_MESSAGE,
  UNKNOWN_OUTCOME_MESSAGE,
  confirmationMatches,
  deleteAccount,
  type DeleteAccountDeps,
} from './deleteAccount'

const REFUSED = new Error('refused')

function deps(overrides: Partial<DeleteAccountDeps> = {}) {
  const calls: string[] = []
  const value: DeleteAccountDeps = {
    currentSub: () => 'user-a',
    markIntent: vi.fn(async (sub: string) => {
      calls.push(`intent:${sub}`)
    }),
    requestDeletion: vi.fn(async () => {
      calls.push('requestDeletion')
    }),
    clearPending: vi.fn(async () => {
      calls.push('clearPending')
    }),
    markAccepted: vi.fn(async (sub: string) => {
      calls.push(`accepted:${sub}`)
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
    navigateToDeleted: vi.fn((outcome: { localResetComplete: boolean }) => {
      calls.push(`navigate:${outcome.localResetComplete}`)
    }),
    isRefusal: (error) => error === REFUSED,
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
  it('on 202: intent before the request, accepted after it, then the reset, then the sign-out', async () => {
    const { value, calls } = deps()

    const result = await deleteAccount(value)

    expect(result).toEqual({ ok: true, localResetComplete: true })
    expect(calls).toEqual([
      'intent:user-a',
      'requestDeletion',
      'accepted:user-a',
      'reset:user-a',
      'clearPending',
      'clearTokens',
      'clearQueries',
      'navigate:true',
    ])
  })

  it('a definitive refusal (4xx): the intent is removed, nothing local is touched, the user stays signed in', async () => {
    const { value, calls } = deps({
      requestDeletion: vi.fn(async () => {
        throw REFUSED
      }),
    })

    const result = await deleteAccount(value)

    expect(result).toEqual({ ok: false, message: NOT_STARTED_MESSAGE })
    expect(calls).toEqual(['intent:user-a', 'clearPending'])
    expect(value.resetLocalHealthState).not.toHaveBeenCalled()
    expect(value.clearTokens).not.toHaveBeenCalled()
    expect(value.navigateToDeleted).not.toHaveBeenCalled()
  })

  it('an unknown outcome: the intent is kept, nothing is claimed, the user stays signed in', async () => {
    const { value, calls } = deps({
      requestDeletion: vi.fn(async () => {
        throw new TypeError('Failed to fetch')
      }),
    })

    const result = await deleteAccount(value)

    expect(result).toEqual({ ok: false, message: UNKNOWN_OUTCOME_MESSAGE })
    expect(calls).toEqual(['intent:user-a'])
    expect(value.clearPending).not.toHaveBeenCalled()
    expect(value.resetLocalHealthState).not.toHaveBeenCalled()
  })

  it('when no one is signed in: refuses before any marker or request', async () => {
    const { value } = deps({ currentSub: () => null })

    const result = await deleteAccount(value)

    expect(result).toEqual({ ok: false, message: NOT_SIGNED_IN_MESSAGE })
    expect(value.markIntent).not.toHaveBeenCalled()
    expect(value.requestDeletion).not.toHaveBeenCalled()
  })

  it('when the intent cannot be written: nothing is sent', async () => {
    const { value } = deps({
      markIntent: vi.fn(async () => {
        throw new Error('storage unavailable')
      }),
    })

    const result = await deleteAccount(value)

    expect(result).toEqual({ ok: false, message: NOT_STARTED_MESSAGE })
    expect(value.requestDeletion).not.toHaveBeenCalled()
  })

  it('when the local reset does not complete: signs out, keeps the accepted marker, and leaves saying so', async () => {
    const { value, calls } = deps({
      resetLocalHealthState: vi.fn(async () => {
        throw new Error('a pass in another window did not finish')
      }),
    })

    const result = await deleteAccount(value)

    expect(result).toEqual({ ok: true, localResetComplete: false })
    expect(value.clearPending).not.toHaveBeenCalled()
    expect(calls).toEqual([
      'intent:user-a',
      'requestDeletion',
      'accepted:user-a',
      'clearTokens',
      'clearQueries',
      'navigate:false',
    ])
  })
})
