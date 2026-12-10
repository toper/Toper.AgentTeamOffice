import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

const hub = vi.hoisted(() => ({
  start: vi.fn<() => Promise<void>>(),
  stop: vi.fn(() => Promise.resolve()),
  onclose: undefined as undefined | (() => Promise<void>),
}))

vi.mock('@microsoft/signalr', () => ({
  HubConnectionBuilder: class {
    withUrl() { return this }
    withAutomaticReconnect() { return this }
    build() {
      return {
        on: vi.fn(),
        onreconnecting: vi.fn(),
        onreconnected: vi.fn(),
        onclose: (cb: () => Promise<void>) => (hub.onclose = cb),
        start: hub.start,
        stop: hub.stop,
      }
    }
  },
}))

import { connectOffice } from '../src/api/officeHub'
import { useOfficeStore } from '../src/stores/office'

describe('connectOffice', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.useFakeTimers()
    hub.start.mockReset()
    hub.stop.mockClear()
  })
  afterEach(() => vi.useRealTimers())

  it('retries_failed_start_with_backoff_until_online', async () => {
    hub.start.mockRejectedValueOnce(new Error('x')).mockRejectedValueOnce(new Error('x')).mockResolvedValue()
    const store = useOfficeStore()
    const onLost = vi.fn()
    connectOffice(store, onLost)

    await vi.advanceTimersByTimeAsync(0)
    expect(hub.start).toHaveBeenCalledTimes(1)
    expect(store.connection).toBe('offline')
    expect(onLost).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(1999)
    expect(hub.start).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(hub.start).toHaveBeenCalledTimes(2)
    expect(store.connection).toBe('offline')

    await vi.advanceTimersByTimeAsync(5000)
    expect(hub.start).toHaveBeenCalledTimes(3)
    expect(store.connection).toBe('online')

    await vi.advanceTimersByTimeAsync(60000)
    expect(hub.start).toHaveBeenCalledTimes(3)
  })

  it('stop_ends_retrying', async () => {
    hub.start.mockRejectedValue(new Error('x'))
    const conn = connectOffice(useOfficeStore())
    await vi.advanceTimersByTimeAsync(0)
    await conn.stop()
    await vi.advanceTimersByTimeAsync(60000)
    expect(hub.start).toHaveBeenCalledTimes(1)
    expect(hub.stop).toHaveBeenCalled()
  })

  it('close_reports_loss_and_restarts', async () => {
    hub.start.mockResolvedValue()
    const store = useOfficeStore()
    const onLost = vi.fn()
    connectOffice(store, onLost)
    await vi.advanceTimersByTimeAsync(0)
    expect(store.connection).toBe('online')

    const closing = hub.onclose!()
    await vi.advanceTimersByTimeAsync(0)
    await closing
    expect(onLost).toHaveBeenCalledTimes(1)
    expect(hub.start).toHaveBeenCalledTimes(2)
    expect(store.connection).toBe('online')
  })

  it('close_after_stop_does_not_report_loss', async () => {
    hub.start.mockResolvedValue()
    const onLost = vi.fn()
    const conn = connectOffice(useOfficeStore(), onLost)
    await vi.advanceTimersByTimeAsync(0)

    await conn.stop()
    await hub.onclose!()
    expect(onLost).not.toHaveBeenCalled()
    expect(hub.start).toHaveBeenCalledTimes(1)
  })

  it('stop_during_start_does_not_report_loss', async () => {
    let rejectStart!: (e: Error) => void
    hub.start.mockImplementation(() => new Promise<void>((_, reject) => (rejectStart = reject)))
    const store = useOfficeStore()
    const onLost = vi.fn()
    const conn = connectOffice(store, onLost)
    await vi.advanceTimersByTimeAsync(0)
    expect(store.connection).toBe('connecting')

    await conn.stop()
    rejectStart(new Error('The connection was stopped during negotiation.'))
    await vi.advanceTimersByTimeAsync(60000)
    expect(onLost).not.toHaveBeenCalled()
    expect(store.connection).not.toBe('offline')
    expect(hub.start).toHaveBeenCalledTimes(1)
  })

  it('failing_onLost_does_not_break_retrying', async () => {
    hub.start.mockRejectedValueOnce(new Error('x')).mockResolvedValue()
    const store = useOfficeStore()
    connectOffice(store, () => Promise.reject(new Error('boom')))
    await vi.advanceTimersByTimeAsync(2000)
    expect(store.connection).toBe('online')
  })
})
