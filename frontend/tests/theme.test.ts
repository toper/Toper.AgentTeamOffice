import { describe, expect, it } from 'vitest'
import { applyTheme, DARK_CLASS, storedTheme, THEME_KEY } from '../src/theme'

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial))
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
  }
}

function fakeRoot() {
  const classes = new Set<string>()
  return {
    classes,
    classList: { toggle: (c: string, on: boolean) => (on ? classes.add(c) : classes.delete(c)) },
  } as unknown as Element & { classes: Set<string> }
}

describe('storedTheme', () => {
  it('defaults_to_light', () => {
    expect(storedTheme(memoryStorage())).toBe('light')
    expect(storedTheme(undefined)).toBe('light')
    expect(storedTheme(memoryStorage({ [THEME_KEY]: 'blue' }))).toBe('light')
  })

  it('returns_dark_only_when_stored', () => {
    expect(storedTheme(memoryStorage({ [THEME_KEY]: 'dark' }))).toBe('dark')
  })

  it('falls_back_to_light_when_storage_throws', () => {
    const blocked = { getItem: () => { throw new Error('SecurityError') } }
    expect(storedTheme(blocked)).toBe('light')
  })
})

describe('applyTheme', () => {
  it('toggles_class_and_persists_choice', () => {
    const root = fakeRoot()
    const storage = memoryStorage()
    applyTheme('dark', root, storage)
    expect(root.classes.has(DARK_CLASS)).toBe(true)
    expect(storage.data.get(THEME_KEY)).toBe('dark')

    applyTheme('light', root, storage)
    expect(root.classes.has(DARK_CLASS)).toBe(false)
    expect(storage.data.get(THEME_KEY)).toBe('light')
  })
})
