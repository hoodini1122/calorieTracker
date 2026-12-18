import { describe, expect, it } from 'vitest'
import { BUSY, CANCELLED, withTypeLock } from './healthSyncLock'

/** A task that holds the slot until released. */
function holder(): { task: () => Promise<string>; release: () => void } {
  let release!: () => void
  const gate = new Promise<void>((resolve) => (release = resolve))
  return { task: async () => (await gate, 'held'), release }
}

describe('withTypeLock', () => {
  it('serializes two runs for one type, in arrival order', async () => {
    const order: string[] = []
    const first = holder()
    const a = withTypeLock('STEPS', async () => {
      order.push('a-start')
      const r = await first.task()
      order.push('a-end')
      return r
    })
    const b = withTypeLock('STEPS', async () => {
      order.push('b-start')
      return 'b'
    })

    first.release()
    expect(await a).toBe('held')
    expect(await b).toBe('b')
    expect(order).toEqual(['a-start', 'a-end', 'b-start'])
  })

  it('a waiter past the timeout gets BUSY and its task never runs', async () => {
    const first = holder()
    const a = withTypeLock('STEPS', first.task)
    let ran = false

    const b = await withTypeLock('STEPS', async () => {
      ran = true
      return 'b'
    }, { timeoutMs: 5 })

    expect(b).toBe(BUSY)
    expect(ran).toBe(false)
    first.release()
    await a
  })

  it('the slot is released when a task throws, so the next run proceeds', async () => {
    await expect(withTypeLock('STEPS', async () => { throw new Error('boom') })).rejects.toThrow('boom')
    expect(await withTypeLock('STEPS', async () => 'next')).toBe('next')
  })

  it('different types do not wait for each other', async () => {
    const first = holder()
    const a = withTypeLock('STEPS', first.task)
    expect(await withTypeLock('HEART_RATE', async () => 'hr')).toBe('hr')
    first.release()
    await a
  })

  it('a timed-out waiter does not block the runs queued behind it', async () => {
    const first = holder()
    const a = withTypeLock('STEPS', first.task)
    const timedOut = await withTypeLock('STEPS', async () => 'never', { timeoutMs: 5 })
    const third = withTypeLock('STEPS', async () => 'third')

    first.release()
    expect(timedOut).toBe(BUSY)
    expect(await third).toBe('third')
    await a
  })

  it('reports the queue position when a run has to wait, and when it is granted', async () => {
    const first = holder()
    const a = withTypeLock('STEPS', first.task)
    const positions: number[] = []
    let granted = false
    const b = withTypeLock('STEPS', async () => 'b', {
      onQueued: (p) => positions.push(p),
      onGranted: () => {
        granted = true
      },
    })

    expect(positions).toEqual([1])
    expect(granted).toBe(false)
    first.release()
    expect(await b).toBe('b')
    expect(granted).toBe(true)
    await a
  })

  it('an aborted wait resolves CANCELLED, never runs the task, and leaves the queue to the next run', async () => {
    const first = holder()
    const a = withTypeLock('STEPS', first.task)
    const controller = new AbortController()
    let ran = false
    const waiting = withTypeLock('STEPS', async () => {
      ran = true
      return 'x'
    }, { signal: controller.signal })
    const after = withTypeLock('STEPS', async () => 'after')

    controller.abort()
    expect(await waiting).toBe(CANCELLED)
    first.release()
    expect(await after).toBe('after')
    expect(ran).toBe(false)
    await a
  })

  it('an already-aborted signal cancels without queueing', async () => {
    const controller = new AbortController()
    controller.abort()
    let ran = false
    const result = await withTypeLock('STEPS', async () => {
      ran = true
    }, { signal: controller.signal })
    expect(result).toBe(CANCELLED)
    expect(ran).toBe(false)
  })
})
