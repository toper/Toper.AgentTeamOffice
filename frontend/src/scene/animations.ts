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
}

const ARMS = ['arm-left', 'arm-right']
const UPPER_BODY = ['torso', 'head']

/**
 * Kenney Mini Characters clips for a pose. Seated poses keep the legs (and hips) of `sit` and take
 * the upper body from a standing clip, which only animates torso, head and arms: typing is
 * sit + interact-right, raising a hand is sit + emote-yes, leaning back is sit + idle breathing.
 * Relaxing (idle, hands behind the head) uses the same clips as leaning back; Character bends them (relaxPose.ts).
 * Browsing at a shelf alternates pick-up and interact-left (see browseCycle).
 */
export function clipLayers(anim: Anim, posture: Posture): ClipLayer[] {
  if (posture === 'walking') return [{ clip: 'walk' }]
  if (posture === 'running') return [{ clip: 'sprint' }]
  if (posture === 'seated')
    switch (anim) {
      case 'type':
        return [{ clip: 'sit', except: ARMS }, { clip: 'interact-right' }]
      case 'raiseHand':
        return [{ clip: 'sit', except: ARMS }, { clip: 'emote-yes' }]
      case 'leanBack':
      case 'relax':
        return [{ clip: 'sit' }, { clip: 'idle', only: UPPER_BODY }]
      default:
        return [{ clip: 'sit' }]
    }
  switch (anim) {
    case 'type':
      return [{ clip: 'interact-right' }]
    case 'raiseHand':
      return [{ clip: 'emote-yes' }]
    case 'browse':
      return [{ clip: 'pick-up' }]
    default:
      return [{ clip: 'idle' }]
  }
}

/** Clips played one after another while browsing at a shelf, each for this long. */
export const BROWSE_CYCLE = ['pick-up', 'interact-left'] as const
export const BROWSE_STEP_SECONDS = 1.6

/** The clip to play: the wanted one if the model has it, otherwise idle (or nothing). */
export function resolveClip(available: readonly string[], wanted: string): string | undefined {
  if (available.includes(wanted)) return wanted
  return available.includes('idle') ? 'idle' : undefined
}
