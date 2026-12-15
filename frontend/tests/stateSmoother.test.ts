import { describe, expect, it } from 'vitest'
import type { Look } from '../src/office/look'
import { LIBRARY_MIN_MS, LIBRARY_RETURN_MS, MAX_LAG_MS, PHONE_MIN_MS, StateSmoother } from '../src/scene/stateSmoother'

describe('StateSmoother', () => {
  it('starts_with_the_initial_state', () => {
    expect(new StateSmoother('library', 0).current(0)).toBe('library')
  })

  it('non_library_changes_apply_immediately', () => {
    const s = new StateSmoother('idle', 0)
    s.observe('thinking', 100)
    expect(s.current(100)).toBe('thinking')
    s.observe('waiting', 200)
    expect(s.current(200)).toBe('waiting')
  })

  it('short_library_does_not_go_to_the_shelf', () => {
    const s = new StateSmoother('thinking', 0)
    s.observe('library', 1000)
    s.observe('thinking', 1300)

    for (let t = 1000; t < 10_000; t += 50) expect(s.current(t)).toBe('thinking')
  })

  it('library_lasting_a_second_goes_to_the_shelf', () => {
    const s = new StateSmoother('thinking', 0)
    s.observe('library', 1000)

    expect(s.current(1000 + LIBRARY_MIN_MS - 1)).toBe('thinking')
    expect(s.current(1000 + LIBRARY_MIN_MS)).toBe('library')
  })

  it('reading_again_soon_after_goes_to_the_shelf_at_once', () => {
    const s = new StateSmoother('thinking', 0)
    s.observe('library', 1000)
    s.observe('thinking', 1200)
    s.observe('library', 3000)

    expect(s.current(3000)).toBe('library')
  })

  it('returns_to_the_desk_at_least_a_second_after_the_last_library', () => {
    const s = new StateSmoother('library', 0)
    s.observe('computer', 5000)

    expect(LIBRARY_RETURN_MS).toBeGreaterThanOrEqual(1000)
    expect(s.current(5000 + LIBRARY_RETURN_MS - 1)).toBe('library')
    expect(s.current(5000 + LIBRARY_RETURN_MS)).toBe('computer')
  })

  it('library_again_before_returning_keeps_the_character_at_the_shelf', () => {
    const s = new StateSmoother('library', 0)
    s.observe('thinking', 1000)
    s.observe('library', 2000)
    s.observe('thinking', 2500)

    expect(s.current(2500 + LIBRARY_RETURN_MS - 1)).toBe('library')
    expect(s.current(2500 + LIBRARY_RETURN_MS)).toBe('thinking')
  })

  it('next_change_tells_when_to_look_again', () => {
    const s = new StateSmoother('thinking', 0)
    expect(s.nextChangeAt()).toBeUndefined()
    s.observe('library', 1000)
    expect(s.nextChangeAt()).toBe(1000 + LIBRARY_MIN_MS)
  })

  it('a_quick_call_keeps_the_phone_in_the_hand_for_a_moment', () => {
    const s = new StateSmoother('thinking', 0)
    s.observe('phoneText', 1000)
    s.observe('thinking', 1200)

    expect(s.nextChangeAt()).toBe(1000 + PHONE_MIN_MS)
    expect(s.current(1000 + PHONE_MIN_MS - 1)).toBe('phoneText')
    expect(s.current(1000 + PHONE_MIN_MS)).toBe('thinking')
  })

  it('a_phone_already_in_the_hand_at_the_start_stays_for_a_moment_too', () => {
    const s = new StateSmoother('phoneText', 1000)
    s.observe('thinking', 1100)

    expect(s.current(1000 + PHONE_MIN_MS - 1)).toBe('phoneText')
    expect(s.current(1000 + PHONE_MIN_MS)).toBe('thinking')
  })

  it('asking_for_a_decision_puts_the_phone_away_at_once', () => {
    const s = new StateSmoother('phoneCall', 0)
    s.observe('phoneCall', 1000)
    s.observe('waiting', 1100)

    expect(s.current(1100)).toBe('waiting')
  })

  it('never_lags_the_store_by_more_than_3_seconds', () => {
    expect(MAX_LAG_MS).toBeLessThanOrEqual(3000)
    const states: Look[] = ['computer', 'library', 'thinking', 'waiting', 'idle', 'phoneCall', 'phoneText']
    let seed = 42
    const random = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31)

    for (let run = 0; run < 30; run++) {
      const s = new StateSmoother('idle', 0)
      const history: { at: number; state: Look }[] = [{ at: 0, state: 'idle' }]
      let t = 0
      for (let i = 0; i < 60; i++) {
        t += Math.floor(random() * 2500)
        history.push({ at: t, state: states[Math.floor(random() * states.length)] })
      }
      let next = 1
      for (let now = 0; now <= t + 5000; now += 37) {
        for (; next < history.length && history[next].at <= now; next++) s.observe(history[next].state, history[next].at)
        const shown = s.current(now)
        // The shown state must have been the store's state at some moment of the last MAX_LAG_MS.
        const recent = history.filter((h, i) => h.at <= now && (history[i + 1]?.at ?? Infinity) >= now - MAX_LAG_MS)
        expect(recent.map(h => h.state)).toContain(shown)
      }
    }
  })
})
