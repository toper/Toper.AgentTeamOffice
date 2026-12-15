import type { Look } from '../office/look'
import type { IdleAct } from './idleRoutine'

export type Anim =
  | 'type'
  | 'browse'
  | 'leanBack'
  | 'relax'
  | 'raiseHand'
  | 'phoneCall'
  | 'phoneText'
  | 'tidy'
  | 'drink'
  | 'yawn'
  | 'talk'
  | 'listen'
export type Bubble = '…' | '?' | 'zzz' | null

/** Everything a character can be shown doing: its look, how it idles, and the talk when a subagent gets its task. */
export type Act = Look | IdleAct | 'talk' | 'listen'

export interface Pose {
  anim: Anim
  /** Where the character does it: at home (desk, stool, arc spot), at a library shelf or in the coffee corner. */
  at: 'desk' | 'shelf' | 'kitchen'
  bubble: Bubble
  monitorOn: boolean
}

/** Acts → what the character does (spec §8.3). */
const POSES: Record<Act, Pose> = {
  computer: { anim: 'type', at: 'desk', bubble: null, monitorOn: true },
  library: { anim: 'browse', at: 'shelf', bubble: null, monitorOn: true },
  thinking: { anim: 'leanBack', at: 'desk', bubble: '…', monitorOn: true },
  waiting: { anim: 'raiseHand', at: 'desk', bubble: '?', monitorOn: true },
  idle: { anim: 'relax', at: 'desk', bubble: null, monitorOn: false },
  phoneCall: { anim: 'phoneCall', at: 'desk', bubble: null, monitorOn: true },
  phoneText: { anim: 'phoneText', at: 'desk', bubble: null, monitorOn: true },
  tidy: { anim: 'tidy', at: 'desk', bubble: null, monitorOn: true },
  blocked: { anim: 'relax', at: 'desk', bubble: 'zzz', monitorOn: false },
  coffee: { anim: 'drink', at: 'kitchen', bubble: null, monitorOn: false },
  yawn: { anim: 'yawn', at: 'desk', bubble: null, monitorOn: false },
  talk: { anim: 'talk', at: 'desk', bubble: null, monitorOn: true },
  listen: { anim: 'listen', at: 'desk', bubble: null, monitorOn: true },
}

export function poseFor(act: Act): Pose {
  return { ...POSES[act] }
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
  /** The same as shares of the clip's length (the clips of women and men differ in length). */
  share?: [number, number]
}

/** The part of the wave clip where the hand is up: played back and forth it keeps waving above the head. */
export const WAVE_UP: [number, number] = [0.8, 1.7]

/** The middle of the phone clips: without taking the phone out and putting it away. */
export const ON_PHONE: [number, number] = [0.15, 0.85]

const FINGERS = [0, 1, 2, 3, 4].flatMap(f => ['', '1', '2'].map(j => `Finger${f}${j}`))

/** The bones of one arm, shoulder to fingertips (Rocketbox biped names as three.js binds them). */
export function armBones(side: 'L' | 'R'): string[] {
  return ['Clavicle', 'UpperArm', 'Forearm', 'Hand', ...FINGERS].map(part => `Bip01_${side}_${part}`)
}

const RIGHT_ARM = armBones('R')
/** What moves above the desk: standing clips play on these while the rest of the body sits. */
export const UPPER_BODY = ['Bip01_Neck', 'Bip01_Head', ...armBones('L'), ...RIGHT_ARM]

/** Sitting as in `seat`, with the head and the arms from a standing clip. */
const seatedWith = (seat: string, clip: string, share?: [number, number]): ClipLayer[] => [
  { clip: seat, except: UPPER_BODY },
  { clip, only: UPPER_BODY, ...(share && { share }) },
]

/**
 * Rocketbox clips for a pose. Seated at the desk the character keeps its hands on the desk
 * (sit_table_idle): typing reaches for the keyboard on top of it (typingPose), raising a hand takes
 * the right arm from the standing wave, and resting (idle, monitor off) leans back in the chair
 * (sit_chair_idle). The phone, talking and yawning take the head and arms from the standing clips. Standing: work at the counter for typing, waving for a question, reading at the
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
      case 'yawn':
        return seatedWith('sit_chair_idle', 'yawn')
      case 'phoneCall':
        return seatedWith('sit_table_idle', 'phone_talk', ON_PHONE)
      case 'phoneText':
        return seatedWith('sit_table_idle', 'phone_text', ON_PHONE)
      case 'talk':
        return seatedWith('sit_table_idle', 'talk')
      default:
        return [{ clip: 'sit_table_idle' }]
    }
  switch (anim) {
    case 'type':
    case 'tidy':
      return [{ clip: 'work_table' }]
    case 'raiseHand':
      return [{ clip: 'wave', range: WAVE_UP }]
    case 'browse':
      return [{ clip: 'newspaper' }]
    case 'phoneCall':
      return [{ clip: 'phone_talk', share: ON_PHONE }]
    case 'phoneText':
      return [{ clip: 'phone_text', share: ON_PHONE }]
    case 'drink':
      return [{ clip: 'drink' }]
    case 'yawn':
      return [{ clip: 'yawn' }]
    case 'talk':
      return [{ clip: 'talk' }]
    case 'listen':
      return [{ clip: 'listen' }]
    default:
      return [{ clip: 'idle' }]
  }
}

/** Typing at the desk: the seated pose with the hands on the keyboard (see typingPose). */
export function typesWithHands(anim: Anim, posture: Posture): boolean {
  return anim === 'type' && posture === 'seated'
}

/** The clip to play: the wanted one if the model has it, otherwise idle (or nothing). */
export function resolveClip(available: readonly string[], wanted: string): string | undefined {
  if (available.includes(wanted)) return wanted
  return available.includes('idle') ? 'idle' : undefined
}
