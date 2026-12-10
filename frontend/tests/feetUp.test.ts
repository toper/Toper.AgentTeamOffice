import { describe, expect, it } from 'vitest'
import { FEET_UP, approachFeetUp, feetUpOffsets, feetUpView } from '../src/scene/feetUp'

describe('approachFeetUp', () => {
  it('moves_towards_the_target_at_a_fixed_rate_and_stops_there', () => {
    expect(approachFeetUp(0, 1, FEET_UP.blendSeconds / 4)).toBeCloseTo(0.25)
    expect(approachFeetUp(1, 0, FEET_UP.blendSeconds / 4)).toBeCloseTo(0.75)
    expect(approachFeetUp(0.9, 1, FEET_UP.blendSeconds)).toBe(1)
    expect(approachFeetUp(0.1, 0, FEET_UP.blendSeconds)).toBe(0)
    expect(approachFeetUp(1, 1, 0.5)).toBe(1)
  })
})

describe('feetUpOffsets', () => {
  it('is_neutral_at_zero', () => {
    const o = feetUpOffsets(0)
    for (const value of [o.lean, o.legLift, o.headTilt, o.armRaise, o.armBack, o.turn, o.rise, ...o.body, ...o.chair]) expect(value === 0).toBe(true)
    expect(o.chairStretch).toBe(1)
  })

  it('at_full_leans_back_raises_the_seat_and_rolls_in', () => {
    const o = feetUpOffsets(1, { side: 1, away: false })
    expect(o.lean).toBeLessThan(0) // back
    expect(o.headTilt).toBeGreaterThan(0) // forward, not at the ceiling
    expect(o.rise).toBeGreaterThan(0) // the legs lie on the desk top
    expect(o.chairStretch).toBe(FEET_UP.chairStretch)
    expect(o.turn).toBe(FEET_UP.facing.turn)
    expect(o.body).toEqual([...FEET_UP.facing.body])
    // The chair rolls in with the person but stays behind the hips.
    expect(o.chair[1]).toBeGreaterThan(0)
    expect(o.chair[1]).toBeLessThan(o.body[1])
  })

  it('turns_further_with_the_back_to_the_camera', () => {
    expect(Math.abs(feetUpOffsets(1, { side: 1, away: true }).turn)).toBeGreaterThan(Math.abs(feetUpOffsets(1, { side: 1, away: false }).turn))
  })

  it('mirrors_the_turn_and_sideways_offsets_for_the_camera_on_the_right', () => {
    const left = feetUpOffsets(1, { side: 1, away: false })
    const right = feetUpOffsets(1, { side: -1, away: false })
    expect(right.turn).toBe(-left.turn)
    expect(right.body[0]).toBe(-left.body[0])
    expect(right.chair[0]).toBe(-left.chair[0])
    expect(right.body[1]).toBe(left.body[1])
    expect(right.lean).toBe(left.lean)
  })

  it('half_way_is_half_the_pose', () => {
    const half = feetUpOffsets(0.5)
    expect(half.lean).toBeCloseTo(FEET_UP.lean * 0.5)
    expect(half.body[0]).toBeCloseTo(FEET_UP.facing.body[0] * 0.5)
  })
})

describe('feetUpView', () => {
  // Facing +z (yaw 0): the person's left is +x, forward is +z.
  it('camera_in_front_on_the_left', () => {
    expect(feetUpView(0, [1, 1])).toEqual({ side: 1, away: false })
  })

  it('camera_behind_on_the_right', () => {
    expect(feetUpView(0, [-1, -1])).toEqual({ side: -1, away: true })
  })

  it('flips_for_a_person_facing_the_other_way', () => {
    expect(feetUpView(Math.PI, [1, 1])).toEqual({ side: -1, away: true })
  })
})
