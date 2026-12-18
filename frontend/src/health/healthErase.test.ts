import { beforeEach, describe, expect, it, vi } from 'vitest'

const storeMock = vi.hoisted(() => ({
  load: vi.fn(),
  save: vi.fn(),
  clear: vi.fn(async () => {}),
  lastSuccessAt: vi.fn(),
  setLastSuccessAt: vi.fn(),
  clearLastSuccess: vi.fn(async () => {}),
  erasedAt: vi.fn(async () => null),
  setErasedAt: vi.fn(async (_ms: number) => {}),
  saveUploaded: vi.fn(async (_type: string, _map: unknown) => {}),
  saveDeferred: vi.fn(async (_type: string, _claims: unknown[]) => {}),
}))

vi.mock('./pendingStore', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./pendingStore')>()
  return {
    ...actual,
    IndexedDbPendingStore: class {
      constructor() {
        return storeMock
      }
    },
  }
})
vi.mock('../auth/tokenStorage', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../auth/tokenStorage')>()
  return { ...actual, currentSub: vi.fn(() => 'erase-user') }
})
vi.mock('./syncHealth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./syncHealth')>()
  return { ...actual, waitForInFlightPass: vi.fn(actual.waitForInFlightPass) }
})
vi.mock('../api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/client')>()
  return { ...actual, deleteHealthData: vi.fn(async () => {}), postHealthBatch: vi.fn(async () => 200) }
})
vi.mock('../platform/healthConnect', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../platform/healthConnect')>()
  return {
    ...actual,
    readChanges: vi.fn(),
    readRange: vi.fn(),
    readDailyTotals: vi.fn(),
    commit: vi.fn(),
    getStatus: vi.fn(),
    getPermissions: vi.fn(),
  }
})

import * as api from '../api/client'
import * as hc from '../platform/healthConnect'
import { eraseHealthData } from './healthSyncRuntime'
import * as sync from './syncHealth'

beforeEach(() => {
  vi.clearAllMocks()
})

/** Lets pending microtasks run, so a call that is waiting on a gate has reached its await. */
async function settle() {
  for (let i = 0; i < 10; i++) await Promise.resolve()
}

describe('erase does not re-import', () => {
  it('asks the server to erase first, then clears the owed state and last success for every type', async () => {
    await eraseHealthData()

    expect(api.deleteHealthData).toHaveBeenCalledTimes(1)
    expect(storeMock.clear).toHaveBeenCalledTimes(hc.HC_TYPES.length)
    expect(storeMock.clearLastSuccess).toHaveBeenCalledTimes(hc.HC_TYPES.length)
    const deletedAt = vi.mocked(api.deleteHealthData).mock.invocationCallOrder[0]!
    const firstClear = storeMock.clear.mock.invocationCallOrder[0]!
    expect(deletedAt).toBeLessThan(firstClear)
  })

  it('triggers no automatic re-backfill, read, commit or upload', async () => {
    await eraseHealthData()

    expect(hc.readChanges).not.toHaveBeenCalled()
    expect(hc.readRange).not.toHaveBeenCalled()
    expect(hc.readDailyTotals).not.toHaveBeenCalled()
    expect(hc.commit).not.toHaveBeenCalled()
    expect(api.postHealthBatch).not.toHaveBeenCalled()
    expect(storeMock.save).not.toHaveBeenCalled()
  })

  it('when the server erase fails, nothing local is forgotten and no erase time is recorded', async () => {
    vi.mocked(api.deleteHealthData).mockRejectedValueOnce(new Error('500'))

    await expect(eraseHealthData()).rejects.toThrow('500')
    expect(storeMock.clear).not.toHaveBeenCalled()
    expect(storeMock.clearLastSuccess).not.toHaveBeenCalled()
    expect(storeMock.setErasedAt).not.toHaveBeenCalled()
  })

  it('a successful erase records the erase time after the server accepts it, and before clearing', async () => {
    const before = Date.now()
    await eraseHealthData()

    expect(storeMock.setErasedAt).toHaveBeenCalledTimes(1)
    const recorded = vi.mocked(storeMock.setErasedAt).mock.calls[0]![0]
    expect(recorded).toBeGreaterThanOrEqual(before)
    const deletedAt = vi.mocked(api.deleteHealthData).mock.invocationCallOrder[0]!
    const recordedAt = storeMock.setErasedAt.mock.invocationCallOrder[0]!
    const firstClear = storeMock.clear.mock.invocationCallOrder[0]!
    expect(deletedAt).toBeLessThan(recordedAt)
    expect(recordedAt).toBeLessThan(firstClear)
  })
})

describe('the fence: an in-flight pass settles before the erase touches anything', () => {
  it('waits for the in-flight pass, and nothing is deleted or cleared until it has settled', async () => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    vi.mocked(sync.waitForInFlightPass).mockReturnValueOnce(gate)

    const erase = eraseHealthData()
    await settle()
    expect(api.deleteHealthData).not.toHaveBeenCalled()
    expect(storeMock.clear).not.toHaveBeenCalled()

    release()
    await erase
    expect(api.deleteHealthData).toHaveBeenCalledTimes(1)
    const settledAt = vi.mocked(sync.waitForInFlightPass).mock.invocationCallOrder[0]!
    const deletedAt = vi.mocked(api.deleteHealthData).mock.invocationCallOrder[0]!
    expect(settledAt).toBeLessThan(deletedAt)
  })
})

describe('erase forgets what this app uploaded', () => {
  it('clears the uploaded-record map for every type, so a later sweep names nothing from before the erase', async () => {
    await eraseHealthData()
    expect(storeMock.saveUploaded).toHaveBeenCalledTimes(hc.HC_TYPES.length)
    for (const call of storeMock.saveUploaded.mock.calls) expect(call[1]).toEqual({})
    expect(storeMock.saveDeferred).toHaveBeenCalledTimes(hc.HC_TYPES.length)
    for (const call of storeMock.saveDeferred.mock.calls) expect(call[1]).toEqual([])
  })
})
