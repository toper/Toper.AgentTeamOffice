/**
 * Idle pose of the person at the desk: seated as usual, leaning back with both hands behind the head
 * and the head tipped back a little. Kenney Mini Characters have no such clip, so Character bends
 * the 'sit' pose procedurally after each mixer update (the legs keep the plain sitting pose and the
 * chair stays where it is).
 */
export const RELAX = {
  /** Seconds to get into (or out of) the pose. */
  blendSeconds: 0.5,
  /** Body pitch around the seat (negative: backwards). */
  lean: -0.34,
  /** Arms swung up from the 'sit' pose (radians, about the shoulder) and back: hands behind the head. */
  armRaise: 1.8,
  armBack: -0.6,
  /** Head tipped back (negative) on top of the body's lean. */
  headTilt: -0.12,
} as const

/** The blend amount (0 sitting normally … 1 fully relaxed) after dt seconds towards target. */
export function approachRelax(current: number, target: number, dt: number): number {
  const step = dt / RELAX.blendSeconds
  return target > current ? Math.min(target, current + step) : Math.max(target, current - step)
}

export interface RelaxOffsets {
  lean: number
  headTilt: number
  armRaise: number
  armBack: number
}

/** Pose offsets for a blend amount (eased, so the motion starts and ends softly). */
export function relaxOffsets(amount: number): RelaxOffsets {
  const t = amount * amount * (3 - 2 * amount)
  return {
    lean: RELAX.lean * t,
    headTilt: RELAX.headTilt * t,
    armRaise: RELAX.armRaise * t,
    armBack: RELAX.armBack * t,
  }
}
