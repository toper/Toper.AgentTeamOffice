import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { retryWithBackoff } from '../src/scene/retry'

describe('retryWithBackoff', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('retries_after_each_delay_and_repeats_the_last_one', async () => {
    const task = vi.fn().mockRejectedValue(new Error('down'))
    const failures: number[] = []
    retryWithBackoff(task, [5000, 15000, 60000], new AbortController().signal, attempt => failures.push(attempt))

    await vi.advanceTimersByTimeAsync(0)
    expect(task).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(4999)
    expect(task).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(task).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(15000)
    expect(task).toHaveBeenCalledTimes(3)
    await vi.advanceTimersByTimeAsync(60000)
    expect(task).toHaveBeenCalledTimes(4)
    await vi.advanceTimersByTimeAsync(60000)
    expect(task).toHaveBeenCalledTimes(5)
    expect(failures).toEqual([1, 2, 3, 4, 5])
  })

  it('stops_after_success', async () => {
    const task = vi.fn().mockRejectedValueOnce(new Error('down')).mockResolvedValue(undefined)
    const done = retryWithBackoff(task, [5000], new AbortController().signal)

    await vi.advanceTimersByTimeAsync(5000)
    await expect(done).resolves.toBe(true)
    await vi.advanceTimersByTimeAsync(60000)
    expect(task).toHaveBeenCalledTimes(2)
  })

  it('stops_when_aborted', async () => {
    const task = vi.fn().mockRejectedValue(new Error('down'))
    const abort = new AbortController()
    const done = retryWithBackoff(task, [5000], abort.signal)

    await vi.advanceTimersByTimeAsync(0)
    abort.abort()
    await expect(done).resolves.toBe(false)
    await vi.advanceTimersByTimeAsync(60000)
    expect(task).toHaveBeenCalledTimes(1)
  })
})
