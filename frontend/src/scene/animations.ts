import type { ActorState } from '../api/types'

export type Anim = 'type' | 'browse' | 'leanBack' | 'relax' | 'raiseHand' | 'sitIdle'
export type Bubble = '…' | '!' | null

export interface Pose {
  anim: Anim
  /** Where the character does it: at home (desk, stool, arc spot) or at a library shelf. */
  at: 'desk' | 'shelf'
  bubble: Bubble
  monitorOn: boolean
}

/** States → what the character does (spec §8.3). */
const POSES: Record<ActorState, Pose> = {
  computer: { anim: 'type', at: 'desk', bubble: null, monitorOn: true },
  library: { anim: 'browse', at: 'shelf', bubble: null, monitorOn: true },
  thinking: { anim: 'leanBack', at: 'desk', bubble: '…', monitorOn: true },
  waiting: { anim: 'raiseHand', at: 'desk', bubble: '!', monitorOn: true },
  idle: { anim: 'relax', at: 'desk', bubble: null, monitorOn: false },
}

export function poseFor(state: ActorState): Pose {
  return { ...POSES[state] }
}

/** Seated on the desk chair (main character), standing (helpers, subagents, at the shelf), or on the move. */
export type Posture = 'seated' | 'standing' | 'walking' | 'running'

/** One clip of a pose; `except`/`only` restrict it to some bones so clips can be combined. */
export interface ClipLayer {
  clip: string
  except?: string[]
  only?: string[]
  /** Only this part of the clip (seconds), played back and forth. */
  range?: [number, number]
}

/** The part of the wave clip where the hand is up: played back and forth it keeps waving above the head. */
export const WAVE_UP: [number, number] = [0.8, 1.7]

const FINGERS = [0, 1, 2, 3, 4].flatMap(f => ['', '1', '2'].map(j => `Finger${f}${j}`))

/** The bones of one arm, shoulder to fingertips (Rocketbox biped names as three.js binds them). */
export function armBones(side: 'L' | 'R'): string[] {
  return ['Clavicle', 'UpperArm', 'Forearm', 'Hand', ...FINGERS].map(part => `Bip01_${side}_${part}`)
}

const RIGHT_ARM = armBones('R')

/**
 * Rocketbox clips for a pose. Seated at the desk the character keeps its hands on the desk
 * (sit_table_idle): typing adds a small hand movement on top of it (Character), raising a hand takes
 * the right arm from the standing wave, and resting (idle, monitor off) leans back in the chair
 * (sit_chair_idle). Standing: work at the counter for typing, waving for a question, reading at the
 * shelf, otherwise idle. Walking and running share the walk clip (Character speeds it up).
 */
export function clipLayers(anim: Anim, posture: Posture): ClipLayer[] {
  if (posture === 'walking' || posture === 'running') return [{ clip: 'walk' }]
  if (posture === 'seated')
    switch (anim) {
      case 'raiseHand':
        return [{ clip: 'sit_table_idle', except: RIGHT_ARM }, { clip: 'wave', only: RIGHT_ARM, range: WAVE_UP }]
      case 'relax':
        return [{ clip: 'sit_chair_idle' }]
      default:
        return [{ clip: 'sit_table_idle' }]
    }
  switch (anim) {
    case 'type':
      return [{ clip: 'work_table' }]
    case 'raiseHand':
      return [{ clip: 'wave', range: WAVE_UP }]
    case 'browse':
      return [{ clip: 'newspaper' }]
    default:
      return [{ clip: 'idle' }]
  }
}

/** Typing at the desk: the seated pose plus a small alternating hand movement (see Character). */
export function typesWithHands(anim: Anim, posture: Posture): boolean {
  return anim === 'type' && posture === 'seated'
}

/** The clip to play: the wanted one if the model has it, otherwise idle (or nothing). */
export function resolveClip(available: readonly string[], wanted: string): string | undefined {
  if (available.includes(wanted)) return wanted
  return available.includes('idle') ? 'idle' : undefined
}
