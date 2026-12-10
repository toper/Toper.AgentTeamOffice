import { describe, expect, it } from 'vitest'
import { RELAX, approachRelax, relaxOffsets } from '../src/scene/relaxPose'

describe('approachRelax', () => {
  it('moves_towards_the_target_at_a_fixed_rate_and_stops_there', () => {
    expect(approachRelax(0, 1, RELAX.blendSeconds / 4)).toBeCloseTo(0.25)
    expect(approachRelax(1, 0, RELAX.blendSeconds / 4)).toBeCloseTo(0.75)
    expect(approachRelax(0.9, 1, RELAX.blendSeconds)).toBe(1)
    expect(approachRelax(0.1, 0, RELAX.blendSeconds)).toBe(0)
    expect(approachRelax(1, 1, 0.5)).toBe(1)
  })
})

describe('relaxOffsets', () => {
  it('is_neutral_at_zero', () => {
    const o = relaxOffsets(0)
    for (const value of [o.lean, o.headTilt, o.armRaise, o.armBack]) expect(value === 0).toBe(true)
  })

  it('at_full_leans_back_with_the_hands_behind_the_head', () => {
    const o = relaxOffsets(1)
    expect(o.lean).toBe(RELAX.lean)
    expect(o.lean).toBeLessThan(0) // back
    expect(o.headTilt).toBeLessThan(0) // tipped back
    expect(o.armRaise).toBe(RELAX.armRaise)
    expect(o.armBack).toBe(RELAX.armBack)
  })

  it('half_way_is_half_the_pose', () => {
    const half = relaxOffsets(0.5)
    expect(half.lean).toBeCloseTo(RELAX.lean * 0.5)
    expect(half.armRaise).toBeCloseTo(RELAX.armRaise * 0.5)
  })
})
