import { describe, expect, it } from 'vitest'
import { buildDeskModel } from '../src/office/deskModel'
import { session, subagent } from './fixtures'

const at = (minute: number) => `2026-12-10T10:${String(minute).padStart(2, '0')}:00+00:00`

describe('buildDeskModel', () => {
  it('main_is_latest_session', () => {
    const sessions = [session('1:a', 1, at(1)), session('1:b', 1, at(5)), session('1:c', 1, at(3))]

    expect(buildDeskModel(1, sessions, []).main?.key).toBe('1:b')
  })

  it('compares_instants_not_strings', () => {
    // 11:00+02:00 is 09:00Z, earlier than 10:01Z.
    const sessions = [session('1:a', 1, '2026-12-10T11:00:00+02:00'), session('1:b', 1, at(1))]

    expect(buildDeskModel(1, sessions, []).main?.key).toBe('1:b')
  })

  it('helpers_are_other_sessions', () => {
    const sessions = [
      session('1:a', 1, at(1)),
      session('1:b', 1, at(5)),
      session('1:c', 1, at(3)),
      session('2:z', 2, at(9)),
    ]

    expect(buildDeskModel(1, sessions, []).helpers.map(s => s.key)).toEqual(['1:c', '1:a'])
  })

  it('caps_subagents_at_5_with_overflow', () => {
    const sessions = [session('1:a', 1, at(1)), session('1:b', 1, at(2))]
    const subagents = [1, 2, 3, 4, 5, 6, 7].map(i => subagent(`s${i}`, i % 2 ? '1:a' : '1:b', 1, at(i)))

    const model = buildDeskModel(1, sessions, subagents)

    expect(model.subagents.map(s => s.key)).toEqual(['s7', 's6', 's5', 's4', 's3'])
    expect(model.overflow).toBe(2)
  })

  it('ignores_other_users_and_orphan_subagents', () => {
    const sessions = [session('1:a', 1, at(1))]
    const subagents = [subagent('x', '1:a', 1, at(1)), subagent('orphan', '1:gone', 1, at(2)), subagent('other', '2:a', 2, at(3))]

    const model = buildDeskModel(1, sessions, subagents)

    expect(model.subagents.map(s => s.key)).toEqual(['x'])
    expect(model.overflow).toBe(0)
  })

  it('no_sessions_gives_empty_model', () => {
    const model = buildDeskModel(1, [session('2:a', 2, at(1))], [subagent('x', '2:a', 2, at(1))])

    expect(model).toEqual({ main: undefined, helpers: [], subagents: [], overflow: 0 })
  })
})
