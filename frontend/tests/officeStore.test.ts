import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useOfficeStore } from '../src/stores/office'
import { session, subagent, user } from './fixtures'

const T1 = '2026-12-10T10:00:00+00:00'
const T2 = '2026-12-10T10:05:00+00:00'

describe('useOfficeStore', () => {
  beforeEach(() => setActivePinia(createPinia()))

  function seeded() {
    const store = useOfficeStore()
    store.applySnapshot({
      deskCount: 12,
      users: [user(1), user(2)],
      sessions: [session('1:a', 1, T1), session('2:b', 2, T1)],
      subagents: [subagent('1:a:x', '1:a', 1, T1)],
    })
    return store
  }

  it('applySnapshot_replaces_state', () => {
    const store = seeded()
    store.applySnapshot({ deskCount: 6, users: [user(3)], sessions: [session('3:c', 3, T2)], subagents: [] })

    expect(store.deskCount).toBe(6)
    expect([...store.users.keys()]).toEqual([3])
    expect([...store.sessions.keys()]).toEqual(['3:c'])
    expect(store.subagents.size).toBe(0)
  })

  it('sessionUpdated_upserts', () => {
    const store = seeded()
    store.applyDelta('sessionUpdated', session('1:a', 1, T2, { state: 'waiting' }))
    store.applyDelta('sessionUpdated', session('1:new', 1, T2))

    expect(store.sessions.get('1:a')?.state).toBe('waiting')
    expect(store.sessions.has('1:new')).toBe(true)
    expect(store.sessions.size).toBe(3)
  })

  it('sessionRemoved_removes', () => {
    const store = seeded()
    store.applyDelta('sessionRemoved', { key: '1:a' })

    expect(store.sessions.has('1:a')).toBe(false)
    expect(store.subagents.has('1:a:x')).toBe(false)
    expect(store.sessions.has('2:b')).toBe(true)
  })

  it('subagent_deltas_upsert_and_remove', () => {
    const store = seeded()
    store.applyDelta('subagentUpdated', subagent('1:a:y', '1:a', 1, T2))
    store.applyDelta('subagentRemoved', { key: '1:a:x' })

    expect([...store.subagents.keys()]).toEqual(['1:a:y'])
  })

  it('userUpdated_upserts', () => {
    const store = seeded()
    store.applyDelta('userUpdated', user(1, { displayName: 'Ania', desk: 7 }))
    store.applyDelta('userUpdated', user(9))

    expect(store.users.get(1)?.displayName).toBe('Ania')
    expect(store.users.get(1)?.desk).toBe(7)
    expect(store.users.has(9)).toBe(true)
  })

  it('userRemoved_removes_users_sessions_and_subagents', () => {
    const store = seeded()
    store.applyDelta('userRemoved', { userId: 1 })

    expect(store.users.has(1)).toBe(false)
    expect([...store.sessions.keys()]).toEqual(['2:b'])
    expect(store.subagents.size).toBe(0)
  })

  it('counts', () => {
    const store = seeded()
    store.applyDelta('userUpdated', user(3)) // no sessions: not counted as a person
    store.applyDelta('sessionUpdated', session('1:b', 1, T2))
    store.applyDelta('subagentUpdated', subagent('2:b:x', '2:b', 2, T2))

    expect(store.counts).toEqual({ people: 2, sessions: 3, subagents: 2 })
  })

  it('orphan_subagent_is_kept_and_attached_when_session_arrives', () => {
    const store = seeded()
    store.applyDelta('subagentUpdated', subagent('2:late:x', '2:late', 2, T2))

    expect(store.subagents.has('2:late:x')).toBe(true)
    expect(store.counts.subagents).toBe(1) // orphan not counted yet

    store.applyDelta('sessionUpdated', session('2:late', 2, T2))

    expect(store.counts.subagents).toBe(2)
  })

  it('deltas_for_unknown_users_are_ignored', () => {
    const store = seeded()
    expect(() => {
      store.applyDelta('sessionUpdated', session('99:a', 99, T2))
      store.applyDelta('subagentUpdated', subagent('99:a:x', '99:a', 99, T2))
      store.applyDelta('userRemoved', { userId: 99 })
      store.applyDelta('sessionRemoved', { key: 'nope' })
      store.applyDelta('subagentRemoved', { key: 'nope' })
    }).not.toThrow()

    expect(store.sessions.has('99:a')).toBe(false)
    expect(store.subagents.has('99:a:x')).toBe(false)
    expect(store.counts).toEqual({ people: 2, sessions: 2, subagents: 1 })
  })

  it('malformed_and_unknown_deltas_are_ignored', () => {
    const store = seeded()
    expect(() => {
      store.applyDelta('sessionUpdated', null)
      store.applyDelta('userRemoved', 'x')
      store.applyDelta('somethingElse', { key: '1:a' })
    }).not.toThrow()

    expect(store.counts).toEqual({ people: 2, sessions: 2, subagents: 1 })
  })

  it('applying_the_same_delta_twice_is_idempotent', () => {
    const store = seeded()
    const deltas: [string, unknown][] = [
      ['userUpdated', user(3)],
      ['sessionUpdated', session('3:a', 3, T2)],
      ['subagentUpdated', subagent('3:a:x', '3:a', 3, T2)],
      ['subagentRemoved', { key: '1:a:x' }],
      ['sessionRemoved', { key: '2:b' }],
      ['userRemoved', { userId: 2 }],
    ]
    for (const [kind, payload] of deltas) store.applyDelta(kind, payload)
    const once = JSON.stringify([[...store.users], [...store.sessions], [...store.subagents]])

    for (const [kind, payload] of deltas) store.applyDelta(kind, payload)
    const twice = JSON.stringify([[...store.users], [...store.sessions], [...store.subagents]])

    expect(twice).toBe(once)
  })

  describe('shape validation', () => {
    it('userUpdated_without_fields_is_ignored', () => {
      const store = seeded()
      store.applyDelta('userUpdated', {})
      store.applyDelta('userUpdated', { id: 'x', displayName: 'A', color: '#fff', desk: null })

      expect([...store.users.keys()]).toEqual([1, 2])
    })

    it('partial_sessionUpdated_is_ignored', () => {
      const store = seeded()
      store.applyDelta('sessionUpdated', { key: '1:partial', userId: 1 })

      expect(store.sessions.has('1:partial')).toBe(false)
      expect(store.sessions.size).toBe(2)
    })

    it('bad_state_string_is_ignored', () => {
      const store = seeded()
      store.applyDelta('sessionUpdated', session('1:a', 1, T2, { state: 'sleeping' as never }))
      store.applyDelta('subagentUpdated', subagent('1:a:x', '1:a', 1, T2, { state: 'bogus' as never }))

      expect(store.sessions.get('1:a')?.state).toBe('computer')
      expect(store.subagents.get('1:a:x')?.state).toBe('library')
    })

    it('removals_without_key_are_ignored', () => {
      const store = seeded()
      store.applyDelta('sessionRemoved', {})
      store.applyDelta('subagentRemoved', { key: 5 })
      store.applyDelta('userRemoved', {})
      store.applyDelta('userRemoved', { userId: '1' })

      expect(store.users.size).toBe(2)
      expect(store.sessions.size).toBe(2)
      expect(store.subagents.size).toBe(1)
    })

    it('valid_payloads_with_absent_nullable_fields_work', () => {
      const store = seeded()
      store.applyDelta('userUpdated', { id: 3, displayName: 'C', color: '#000' })
      store.applyDelta('sessionUpdated', { key: '3:z', userId: 3, sessionId: 'z', state: 'idle', lastEventAt: T2 })
      store.applyDelta('subagentUpdated', { key: '3:z:q', sessionKey: '3:z', userId: 3, agentId: 'q', state: 'thinking', lastEventAt: T2 })

      expect(store.users.has(3)).toBe(true)
      expect(store.sessions.has('3:z')).toBe(true)
      expect(store.subagents.has('3:z:q')).toBe(true)
    })

    it('snapshot_drops_only_invalid_items', () => {
      const store = useOfficeStore()
      store.applySnapshot({
        deskCount: 4,
        users: [user(1), {} as never],
        sessions: [session('1:a', 1, T1), { key: 'bad' } as never],
        subagents: [subagent('1:a:x', '1:a', 1, T1), null as never],
      })

      expect([...store.users.keys()]).toEqual([1])
      expect([...store.sessions.keys()]).toEqual(['1:a'])
      expect([...store.subagents.keys()]).toEqual(['1:a:x'])
      expect(store.deskCount).toBe(4)
    })

    it('snapshot_with_non_array_lists_or_bad_deskCount_is_tolerated', () => {
      const store = seeded()
      store.applySnapshot({ deskCount: 'x', users: null, sessions: undefined, subagents: 3 } as never)

      expect(store.deskCount).toBe(0)
      expect(store.users.size).toBe(0)
    })

    it('deskCountChanged_grows_the_office_and_bad_payloads_are_ignored', () => {
      const store = seeded()
      store.applyDelta('deskCountChanged', { deskCount: 10 })
      expect(store.deskCount).toBe(10)

      store.applyDelta('deskCountChanged', { deskCount: 'x' })
      store.applyDelta('deskCountChanged', { deskCount: -2 })
      store.applyDelta('deskCountChanged', { deskCount: 10.5 })
      store.applyDelta('deskCountChanged', null)
      expect(store.deskCount).toBe(10)
      expect(store.users.size).toBe(2)
    })
  })
})
