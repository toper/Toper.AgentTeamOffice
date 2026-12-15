import type { HandTarget } from './typingPose'

/** Poses of the hands that no clip has, made with poseArm. */
export type Gesture = 'type' | 'tidy' | 'cheer' | 'shrug'

/** Sizes of the person and the desk the hands are placed by (scene units, in the character's frame). */
export interface Body {
  /** Top of the head above the floor, and the standing height (the proportions follow it). */
  head: number
  standing: number
  deskTop: number
  /** How far ahead the wrists are when typing. */
  keyboard: number
}

/**
 * Typing: the fingers tap in turn (Hz). The wrists are `side` from the middle and `above` the desk top.
 */
const TYPING = { hz: 2.6, side: 0.13, above: 0.07 } as const
/** Papers are knocked even on the desk twice, then held for a while. */
const TIDY = { period: 2.4, knocks: 2, knockSeconds: 0.45, side: 0.15, above: 0.13, lift: 0.09 } as const
const CHEER_HZ = 1.6

/** How high the papers are lifted at time `t` (seconds): 0 = standing on the desk. */
export function paperLift(t: number): number {
  const inKnocks = t % TIDY.period
  if (inKnocks >= TIDY.knocks * TIDY.knockSeconds) return 0
  return TIDY.lift * Math.sin((Math.PI * (inKnocks % TIDY.knockSeconds)) / TIDY.knockSeconds)
}

/** Where a hand goes at time `t` (seconds) and how far its fingers are pressed (0–1). */
export function handTarget(gesture: Gesture, hand: 'L' | 'R', t: number, body: Body): { target: HandTarget; tap: number } {
  switch (gesture) {
    case 'type':
      return {
        target: { side: TYPING.side, height: body.deskTop + TYPING.above, ahead: body.keyboard, palm: 'down' },
        tap: Math.max(0, Math.sin(t * TYPING.hz * 2 * Math.PI + (hand === 'L' ? 0 : Math.PI))),
      }
    case 'tidy':
      return { target: { side: TIDY.side, height: body.deskTop + TIDY.above + paperLift(t), ahead: body.keyboard, palm: 'in' }, tap: 0 }
    case 'cheer':
      return {
        target: {
          side: 0.19 * body.standing,
          height: body.head + 0.08 * body.standing * (1 + Math.sin(t * CHEER_HZ * 2 * Math.PI)) * 0.5,
          ahead: 0.04 * body.standing,
          palm: 'forward',
        },
        tap: 0,
      }
    case 'shrug':
      return { target: { side: 0.25 * body.standing, height: body.head - 0.36 * body.standing, ahead: 0.16 * body.standing, palm: 'up' }, tap: 0 }
  }
}
