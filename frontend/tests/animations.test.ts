import { describe, expect, it } from 'vitest'
import { armBones, clipLayers, ON_PHONE, poseFor, resolveClip, typesWithHands, UPPER_BODY, WAVE_UP, type Act } from '../src/scene/animations'

describe('poseFor', () => {
  it.each<[Act, ReturnType<typeof poseFor>]>([
    ['computer', { anim: 'type', at: 'desk', bubble: null, monitorOn: true }],
    ['library', { anim: 'browse', at: 'shelf', bubble: null, monitorOn: true }],
    ['thinking', { anim: 'leanBack', at: 'desk', bubble: '…', monitorOn: true }],
    ['waiting', { anim: 'raiseHand', at: 'desk', bubble: '?', monitorOn: true }],
    ['idle', { anim: 'relax', at: 'desk', bubble: null, monitorOn: false }],
    ['phoneCall', { anim: 'phoneCall', at: 'desk', bubble: null, monitorOn: true }],
    ['phoneText', { anim: 'phoneText', at: 'desk', bubble: null, monitorOn: true }],
    ['tidy', { anim: 'tidy', at: 'desk', bubble: null, monitorOn: true }],
    ['blocked', { anim: 'relax', at: 'desk', bubble: 'zzz', monitorOn: false }],
    ['coffee', { anim: 'drink', at: 'kitchen', bubble: null, monitorOn: false }],
  ])('maps_%s_as_in_the_spec_table', (state, pose) => {
    expect(poseFor(state)).toEqual(pose)
  })
})

describe('clipLayers', () => {
  it('seated_typing_and_thinking_keep_the_hands_on_the_desk', () => {
    expect(clipLayers('type', 'seated')).toEqual([{ clip: 'sit_table_idle' }])
    expect(clipLayers('leanBack', 'seated')).toEqual([{ clip: 'sit_table_idle' }])
    expect(typesWithHands('type', 'seated')).toBe(true)
    expect(typesWithHands('leanBack', 'seated')).toBe(false)
    expect(typesWithHands('type', 'standing')).toBe(false)
  })

  it('walking_and_running_use_walk', () => {
    expect(clipLayers('type', 'walking')).toEqual([{ clip: 'walk' }])
    expect(clipLayers('type', 'running')).toEqual([{ clip: 'walk' }])
  })

  it('seated_relax_leans_back_in_the_chair', () => {
    expect(clipLayers('relax', 'seated')).toEqual([{ clip: 'sit_chair_idle' }])
  })

  it('seated_raise_hand_waves_with_the_right_arm_only', () => {
    const [sit, wave] = clipLayers('raiseHand', 'seated')

    expect(sit).toEqual({ clip: 'sit_table_idle', except: armBones('R') })
    expect(wave).toEqual({ clip: 'wave', only: armBones('R'), range: WAVE_UP })
    expect(armBones('R')).toContain('Bip01_R_Hand')
    expect(armBones('R')).toContain('Bip01_R_Finger42')
    expect(armBones('R')).toHaveLength(19)
  })

  it('on_the_phone_at_the_desk_only_the_head_and_arms_come_from_the_standing_clip', () => {
    expect(clipLayers('phoneCall', 'seated')).toEqual([
      { clip: 'sit_table_idle', except: UPPER_BODY },
      { clip: 'phone_talk', only: UPPER_BODY, share: ON_PHONE },
    ])
    expect(clipLayers('yawn', 'seated')).toEqual([
      { clip: 'sit_chair_idle', except: UPPER_BODY },
      { clip: 'yawn', only: UPPER_BODY },
    ])
  })

  it('standing_poses', () => {
    expect(clipLayers('drink', 'standing')).toEqual([{ clip: 'drink' }])
    expect(clipLayers('listen', 'standing')).toEqual([{ clip: 'listen' }])
    expect(clipLayers('relax', 'standing')).toEqual([{ clip: 'idle' }])
    expect(clipLayers('raiseHand', 'standing')).toEqual([{ clip: 'wave', range: WAVE_UP }])
    expect(clipLayers('browse', 'standing')).toEqual([{ clip: 'newspaper' }])
    expect(clipLayers('type', 'standing')).toEqual([{ clip: 'work_table' }])
  })
})

describe('resolveClip', () => {
  it('missing_clip_falls_back_to_idle', () => {
    expect(resolveClip(['idle', 'walk'], 'wave')).toBe('idle')
  })

  it('existing_clip_is_used', () => {
    expect(resolveClip(['idle', 'sit_table_idle'], 'sit_table_idle')).toBe('sit_table_idle')
  })

  it('no_idle_either_gives_nothing', () => {
    expect(resolveClip(['walk'], 'sit_table_idle')).toBeUndefined()
  })
})
