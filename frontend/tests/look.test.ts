import { describe, expect, it } from 'vitest'
import { isSessionView } from '../src/api/guards'
import { lookOf } from '../src/office/look'
import { session } from './fixtures'

describe('lookOf', () => {
  it('an_activity_refines_the_state_it_belongs_to', () => {
    expect(lookOf({ state: 'library', activity: 'web' })).toBe('phoneCall')
    expect(lookOf({ state: 'computer', activity: 'mcp' })).toBe('phoneText')
    expect(lookOf({ state: 'thinking', activity: 'compact' })).toBe('tidy')
    expect(lookOf({ state: 'idle', activity: 'blocked' })).toBe('blocked')
  })

  it('without_a_known_activity_it_is_the_state', () => {
    expect(lookOf({ state: 'library' })).toBe('library')
    expect(lookOf({ state: 'library', activity: null })).toBe('library')
    expect(lookOf({ state: 'computer', activity: 'juggling' })).toBe('computer')
    expect(lookOf({ state: 'computer', activity: 'toString' })).toBe('computer')
    expect(lookOf({ state: 'waiting', activity: 'web' })).toBe('waiting')
  })
})

describe('isSessionView', () => {
  const view = session('1:a', 1, '2026-12-10T10:00:00+00:00')

  it('accepts_servers_with_and_without_activities_and_unknown_names', () => {
    expect(isSessionView(view)).toBe(true)
    expect(isSessionView({ ...view, activity: null, signal: null, signalSeq: 0 })).toBe(true)
    expect(isSessionView({ ...view, activity: 'juggling', signal: 'fireworks', signalSeq: 3 })).toBe(true)
  })

  it('rejects_values_of_a_wrong_type', () => {
    expect(isSessionView({ ...view, activity: 5 })).toBe(false)
    expect(isSessionView({ ...view, signalSeq: '3' })).toBe(false)
  })
})
