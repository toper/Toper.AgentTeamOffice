import { describe, expect, it } from 'vitest'
import type { ActorState } from '../src/api/types'
import { clipLayers, poseFor, resolveClip } from '../src/scene/animations'

describe('poseFor', () => {
  it.each<[ActorState, ReturnType<typeof poseFor>]>([
    ['computer', { anim: 'type', at: 'desk', bubble: null, monitorOn: true }],
    ['library', { anim: 'browse', at: 'shelf', bubble: null, monitorOn: true }],
    ['thinking', { anim: 'leanBack', at: 'desk', bubble: '…', monitorOn: true }],
    ['waiting', { anim: 'raiseHand', at: 'desk', bubble: '!', monitorOn: true }],
    ['idle', { anim: 'feetUp', at: 'desk', bubble: null, monitorOn: false }],
  ])('maps_%s_as_in_the_spec_table', (state, pose) => {
    expect(poseFor(state)).toEqual(pose)
  })
})

describe('clipLayers', () => {
  it('seated_typing_keeps_the_legs_of_sit_and_the_arms_of_interact', () => {
    const layers = clipLayers('type', 'seated')

    expect(layers).toEqual([
      { clip: 'sit', except: ['arm-left', 'arm-right'] },
      { clip: 'interact-right' },
    ])
  })

  it('walking_uses_walk_or_sprint', () => {
    expect(clipLayers('type', 'walking')).toEqual([{ clip: 'walk' }])
    expect(clipLayers('type', 'running')).toEqual([{ clip: 'sprint' }])
  })

  it('seated_feet_up_keeps_sit_with_breathing_upper_body', () => {
    expect(clipLayers('feetUp', 'seated')).toEqual([{ clip: 'sit' }, { clip: 'idle', only: ['torso', 'head'] }])
  })

  it('standing_feet_up_is_just_idle', () => {
    expect(clipLayers('feetUp', 'standing')).toEqual([{ clip: 'idle' }])
  })

  it('standing_raise_hand_is_emote_yes', () => {
    expect(clipLayers('raiseHand', 'standing')).toEqual([{ clip: 'emote-yes' }])
  })
})

describe('resolveClip', () => {
  it('missing_clip_falls_back_to_idle', () => {
    expect(resolveClip(['idle', 'walk'], 'interact-right')).toBe('idle')
  })

  it('existing_clip_is_used', () => {
    expect(resolveClip(['idle', 'sit'], 'sit')).toBe('sit')
  })

  it('no_idle_either_gives_nothing', () => {
    expect(resolveClip(['walk'], 'sit')).toBeUndefined()
  })
})
