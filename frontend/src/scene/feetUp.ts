/**
 * Idle pose of the person at the desk: feet up on the desk, leaning back in the chair. Kenney Mini
 * Characters have no such clip, so Character bends the 'sit' pose procedurally after each mixer
 * update. Their legs are short (one bone each, ~0.3 units, hips well below the desk top) and the
 * monitors and the big heads hide the middle of the desk from the isometric camera, so the person
 * pumps the chair up (the legs lie on the desk instead of disappearing under its top), rolls it in
 * and turns towards the camera's side: facing the camera, a little, with the feet beside the
 * monitors; with the back to the camera, a lot, so the legs show beside the head.
 * Offsets are in the seated person's frame: +z towards the desk, +x to the person's left.
 */
export const FEET_UP = {
  /** Seconds to get into (or out of) the pose. */
  blendSeconds: 0.6,
  /** Body pitch around the seat (negative: backwards). */
  lean: -0.42,
  /** Extra leg rotation over the 'sit' clip, raising the straight legs to the desk top. */
  legLift: 0.1,
  /** Arms swung up from the 'sit' pose (radians, about the shoulder) and back: hands behind the head. */
  armRaise: 2.6,
  armBack: -0.9,
  /** Head tipped forward so the person looks ahead rather than at the ceiling. */
  headTilt: 0.3,
  /** The seat goes up by this much (the chair is stretched to match). */
  rise: 0.16,
  /** Chair height scale at full rise (seat ~0.5 units above the floor). */
  chairStretch: 1.32,
  /**
   * Turn (radians, towards the camera's side), where the hips go and where the chair goes (a little
   * behind the hips: the person slouches forward on the seat), for a person facing the camera
   * (`facing`) and one with the back to it (`away`). x is mirrored for the camera on the right.
   */
  facing: { turn: 0.3, body: [0.42, 0.45], chair: [0.36, 0.37] },
  away: { turn: 1.4, body: [-0.66, 0.83], chair: [-0.74, 0.8] },
} as const

/** Where the camera is for the seated person: side +1 on the left, -1 on the right; away: behind. */
export interface FeetUpView {
  side: 1 | -1
  away: boolean
}

/** The blend amount (0 sitting normally … 1 feet on the desk) after dt seconds towards target. */
export function approachFeetUp(current: number, target: number, dt: number): number {
  const step = dt / FEET_UP.blendSeconds
  return target > current ? Math.min(target, current + step) : Math.max(target, current - step)
}

export interface FeetUpOffsets {
  lean: number
  legLift: number
  headTilt: number
  armRaise: number
  armBack: number
  turn: number
  rise: number
  chairStretch: number
  body: [number, number]
  chair: [number, number]
}

/** Pose offsets for a blend amount (eased, so the motion starts and ends softly) and view. */
export function feetUpOffsets(amount: number, view: FeetUpView = { side: 1, away: false }): FeetUpOffsets {
  const t = amount * amount * (3 - 2 * amount)
  const place = view.away ? FEET_UP.away : FEET_UP.facing
  const side = view.side
  return {
    lean: FEET_UP.lean * t,
    legLift: FEET_UP.legLift * t,
    headTilt: FEET_UP.headTilt * t,
    armRaise: FEET_UP.armRaise * t,
    armBack: FEET_UP.armBack * t,
    turn: place.turn * t * side,
    rise: FEET_UP.rise * t,
    chairStretch: 1 + (FEET_UP.chairStretch - 1) * t,
    body: [place.body[0] * t * side, place.body[1] * t],
    chair: [place.chair[0] * t * side, place.chair[1] * t],
  }
}

/**
 * Where the camera is for a person with yaw `facing` (model +z), given the horizontal direction
 * from the scene towards the camera (x, z).
 */
export function feetUpView(facing: number, toCamera: readonly [number, number]): FeetUpView {
  // The person's left (model +x) and forward (model +z) in world coordinates.
  const left = [Math.cos(facing), -Math.sin(facing)]
  const forward = [Math.sin(facing), Math.cos(facing)]
  return {
    side: left[0] * toCamera[0] + left[1] * toCamera[1] >= 0 ? 1 : -1,
    away: forward[0] * toCamera[0] + forward[1] * toCamera[1] < 0,
  }
}
