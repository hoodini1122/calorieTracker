import { beforeEach, describe, expect, it, vi } from 'vitest'

const storeMock = vi.hoisted(() => ({
  load: vi.fn(),
  save: vi.fn(),
  clear: vi.fn(async () => {}),
  lastSuccessAt: vi.fn(),
  setLastSuccessAt: vi.fn(),
  clearLastSuccess: vi.fn(async () => {}),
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

beforeEach(() => {
  vi.clearAllMocks()
})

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

  it('when the server erase fails, nothing local is forgotten', async () => {
    vi.mocked(api.deleteHealthData).mockRejectedValueOnce(new Error('500'))

    await expect(eraseHealthData()).rejects.toThrow('500')
    expect(storeMock.clear).not.toHaveBeenCalled()
    expect(storeMock.clearLastSuccess).not.toHaveBeenCalled()
  })
})
