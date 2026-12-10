import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import type { OfficeDeltas, OfficeSnapshot, SessionView, SubagentView, UserView } from '../api/types'

export type ConnectionState = 'connecting' | 'online' | 'offline'

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

/**
 * Live office state fed by the hub. Tolerates out-of-order data: deltas for unknown users are
 * ignored, a subagent whose session is unknown is kept until the session arrives, removals of
 * unknown keys are no-ops and every delta is idempotent. A snapshot replaces everything.
 */
export const useOfficeStore = defineStore('office', () => {
  const deskCount = ref(0)
  const users = ref(new Map<number, UserView>())
  const sessions = ref(new Map<string, SessionView>())
  const subagents = ref(new Map<string, SubagentView>())
  const connection = ref<ConnectionState>('connecting')

  const counts = computed(() => {
    const people = new Set<number>()
    for (const s of sessions.value.values()) people.add(s.userId)
    let attached = 0
    for (const a of subagents.value.values()) if (sessions.value.has(a.sessionKey)) attached++
    return { people: people.size, sessions: sessions.value.size, subagents: attached }
  })

  function applySnapshot(s: OfficeSnapshot) {
    deskCount.value = s.deskCount
    users.value = new Map(s.users.map(u => [u.id, u]))
    sessions.value = new Map(s.sessions.map(x => [x.key, x]))
    subagents.value = new Map(s.subagents.map(x => [x.key, x]))
  }

  /** Back to the initial empty state (on logout). */
  function reset() {
    applySnapshot({ deskCount: 0, users: [], sessions: [], subagents: [] })
    connection.value = 'connecting'
  }

  const handlers: { [K in keyof OfficeDeltas]: (p: OfficeDeltas[K]) => void } = {
    sessionUpdated(p) {
      if (users.value.has(p.userId)) sessions.value.set(p.key, p)
    },
    sessionRemoved(p) {
      sessions.value.delete(p.key)
      for (const [key, a] of subagents.value) if (a.sessionKey === p.key) subagents.value.delete(key)
    },
    subagentUpdated(p) {
      if (users.value.has(p.userId)) subagents.value.set(p.key, p)
    },
    subagentRemoved(p) {
      subagents.value.delete(p.key)
    },
    userUpdated(p) {
      users.value.set(p.id, p)
    },
    userRemoved(p) {
      users.value.delete(p.userId)
      for (const [key, s] of sessions.value) if (s.userId === p.userId) sessions.value.delete(key)
      for (const [key, a] of subagents.value) if (a.userId === p.userId) subagents.value.delete(key)
    },
  }

  function applyDelta(kind: string, payload: unknown) {
    if (!Object.hasOwn(handlers, kind) || !isObject(payload)) return
    ;(handlers[kind as keyof OfficeDeltas] as (p: unknown) => void)(payload)
  }

  return { deskCount, users, sessions, subagents, connection, counts, applySnapshot, applyDelta, reset }
})
