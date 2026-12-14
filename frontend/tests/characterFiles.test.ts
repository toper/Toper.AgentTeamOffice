import { describe, expect, it } from 'vitest'
import { CHARACTER_BODY, CHARACTER_LABELS, CHARACTERS, portraitUrl } from '../src/scene/assets'

// Lazy glob: only the file names are needed, nothing is loaded.
const files = new Set(
  Object.keys(import.meta.glob('../public/models/characters/**/*.{glb,webp}')).map(p => p.replace('../public', '')),
)

describe('character files', () => {
  it('has a model and a portrait for every character', () => {
    const missing = CHARACTERS.flatMap(name => [`/models/characters/${name}.glb`, portraitUrl(name)]).filter(
      url => !files.has(url),
    )
    expect(missing).toEqual([])
  })

  it('has the animation set of every body type in use', () => {
    for (const body of new Set(Object.values(CHARACTER_BODY))) {
      expect(files.has(`/models/characters/anims-${body}.glb`)).toBe(true)
    }
  })

  it('gives every character a distinct label', () => {
    const labels = CHARACTERS.map(name => CHARACTER_LABELS[name])
    expect(new Set(labels).size).toBe(CHARACTERS.length)
  })
})
