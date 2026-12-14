import { beforeEach, describe, expect, it, vi } from 'vitest'

const requested: string[] = []
let failCharacters = false

vi.mock('three/addons/loaders/GLTFLoader.js', async () => {
  const { Group } = await import('three')
  return {
    GLTFLoader: class {
      async loadAsync(url: string) {
        requested.push(url)
        if (failCharacters && url.includes('/characters/')) throw new Error('404')
        return { scene: new Group(), animations: [] }
      }
      setMeshoptDecoder() {
        return this
      }
    },
  }
})

describe('loadAssets', () => {
  beforeEach(() => {
    requested.length = 0
    failCharacters = false
    vi.resetModules()
  })

  it('does_not_request_characters_and_loads_them_on_demand', async () => {
    const { loadAssets } = await import('../src/scene/assets')
    const assets = await loadAssets()

    expect(requested.length).toBeGreaterThan(0)
    expect(requested.every(u => u.includes('/furniture/'))).toBe(true)

    await assets.character('business-female-01')
    expect(requested.filter(u => u.includes('/characters/')).sort()).toEqual([
      '/models/characters/anims-female.glb',
      '/models/characters/business-female-01.glb',
    ])

    // The animation set is loaded once per body type.
    await assets.character('female-adult-05')
    expect(requested.filter(u => u.includes('anims-female')).length).toBe(1)
  })

  it('succeeds_when_character_models_fail_to_load', async () => {
    failCharacters = true
    const { loadAssets } = await import('../src/scene/assets')
    const assets = await loadAssets()

    await expect(assets.character('male-adult-02')).rejects.toThrow('404')
  })
})

describe('fitClips', () => {
  it('scales_the_pelvis_height_and_drops_its_forward_drift', async () => {
    const { AnimationClip, QuaternionKeyframeTrack, VectorKeyframeTrack } = await import('three')
    const { fitClips } = await import('../src/scene/assets')
    const pelvis = (values: number[]) => new VectorKeyframeTrack('Bip01_Pelvis.position', [0, 1], values)
    const spin = new QuaternionKeyframeTrack('Bip01_Spine.quaternion', [0], [0, 0, 0, 1])
    const idle = new AnimationClip('idle', 1, [pelvis([0, 0.9, 0, 0, 0.9, 0])])
    const walk = new AnimationClip('walk', 1, [pelvis([0, 0.9, 0, 0.1, 0.88, 1.2]), spin])

    const [fittedIdle, fittedWalk] = fitClips([idle, walk], 1.0)

    expect(Array.from(fittedIdle.tracks[0].values)).toEqual([0, 1, 0, 0, 1, 0])
    const values = Array.from(fittedWalk.tracks[0].values)
    expect(values[3]).toBe(0)
    expect(values[5]).toBe(0)
    expect(values[4]).toBeCloseTo(0.88 / 0.9)
    expect(fittedWalk.tracks[1]).toBe(spin)
    // The shared set is never modified.
    expect(walk.tracks[0].values[5]).toBeCloseTo(1.2)
  })
})
