import type { SessionView, SubagentView, UserView } from '../src/api/types'

export function user(id: number, extra: Partial<UserView> = {}): UserView {
  return { id, displayName: `Osoba ${id}`, color: '#336699', desk: id, ...extra }
}

export function session(key: string, userId: number, lastEventAt: string, extra: Partial<SessionView> = {}): SessionView {
  return {
    key,
    userId,
    sessionId: key,
    folder: 'repo',
    branch: 'main',
    title: null,
    state: 'computer',
    lastEventAt,
    ...extra,
  }
}

export function subagent(key: string, sessionKey: string, userId: number, lastEventAt: string, extra: Partial<SubagentView> = {}): SubagentView {
  return {
    key,
    sessionKey,
    userId,
    agentId: key,
    agentType: 'Explore',
    state: 'library',
    lastEventAt,
    ...extra,
  }
}
