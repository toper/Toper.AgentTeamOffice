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

    await assets.character('female-a')
    expect(requested.filter(u => u.includes('/characters/'))).toEqual(['/models/characters/character-female-a.glb'])
  })

  it('succeeds_when_character_models_fail_to_load', async () => {
    failCharacters = true
    const { loadAssets } = await import('../src/scene/assets')
    const assets = await loadAssets()

    await expect(assets.character('male-a')).rejects.toThrow('404')
  })
})
