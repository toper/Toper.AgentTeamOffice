import { describe, expect, it } from 'vitest'
import { COFFEE_AFTER_MS, COFFEE_EVERY_MS, COFFEE_MS, COFFEE_SPREAD_MS, idleAct, spreadOf, YAWN_EVERY_MS, YAWN_MS } from '../src/scene/idleRoutine'

describe('idleAct', () => {
  it('a_short_break_is_just_resting', () => {
    for (let t = 0; t < COFFEE_AFTER_MS; t += 1000) expect(idleAct(t, 0)).toBe('idle')
  })

  it('goes_for_a_coffee_then_rests_then_yawns', () => {
    expect(idleAct(COFFEE_AFTER_MS, 0)).toBe('coffee')
    expect(idleAct(COFFEE_AFTER_MS + COFFEE_MS - 1, 0)).toBe('coffee')
    const back = COFFEE_AFTER_MS + COFFEE_MS
    expect(idleAct(back, 0)).toBe('idle')
    expect(idleAct(back + YAWN_EVERY_MS - YAWN_MS, 0)).toBe('yawn')
    expect(idleAct(back + YAWN_EVERY_MS, 0)).toBe('idle')
  })

  it('has_another_coffee_later', () => {
    expect(idleAct(COFFEE_AFTER_MS + COFFEE_EVERY_MS, 0)).toBe('coffee')
  })

  it('the_spread_delays_the_coffee', () => {
    expect(idleAct(COFFEE_AFTER_MS, 0.5)).toBe('idle')
    expect(idleAct(COFFEE_AFTER_MS + COFFEE_SPREAD_MS / 2, 0.5)).toBe('coffee')
  })
})

describe('spreadOf', () => {
  it('is_stable_and_spreads_similar_ids', () => {
    const spreads = Array.from({ length: 40 }, (_, i) => spreadOf(`1:session-${i}`))
    expect(spreadOf('1:session-3')).toBe(spreads[3])
    for (const s of spreads) {
      expect(s).toBeGreaterThanOrEqual(0)
      expect(s).toBeLessThan(1)
    }
    expect(Math.max(...spreads) - Math.min(...spreads)).toBeGreaterThan(0.6)
  })
})
