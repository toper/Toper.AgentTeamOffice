import { describe, expect, it } from 'vitest'
import { handTarget, paperLift, type Body } from '../src/scene/gestures'

const body: Body = { head: 1.4, standing: 1.8, deskTop: 0.75, keyboard: 0.35 }
const seconds = Array.from({ length: 60 }, (_, i) => i * 0.1)

describe('handTarget', () => {
  it('typing_taps_with_one_hand_at_a_time', () => {
    for (const t of seconds) {
      const [left, right] = (['L', 'R'] as const).map(hand => handTarget('type', hand, t, body).tap)
      expect(Math.min(left, right)).toBeCloseTo(0)
    }
  })

  it('tidying_keeps_the_hands_above_the_desk', () => {
    for (const t of seconds) expect(handTarget('tidy', 'L', t, body).target.height).toBeGreaterThan(body.deskTop)
    expect(Math.max(...seconds.map(paperLift))).toBeGreaterThan(0.05)
    expect(Math.min(...seconds.map(paperLift))).toBeGreaterThanOrEqual(0)
  })

  it('cheering_holds_the_hands_at_least_at_the_top_of_the_head', () => {
    for (const t of seconds) expect(handTarget('cheer', 'R', t, body).target.height).toBeGreaterThanOrEqual(body.head)
  })

  it('a_shrug_is_wide_and_below_the_head_with_the_palms_up', () => {
    const { target } = handTarget('shrug', 'R', 0, body)
    expect(target.palm).toBe('up')
    expect(target.height).toBeLessThan(body.head)
    expect(target.side).toBeGreaterThan(handTarget('type', 'R', 0, body).target.side)
  })
})
