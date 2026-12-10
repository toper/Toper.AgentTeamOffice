import type { SessionView, SubagentView } from '../api/types'

export const MAX_VISIBLE_SUBAGENTS = 5

export interface DeskModel {
  /** The user's freshest session: the character sitting at the desk. */
  main?: SessionView
  /** The user's other sessions, newest first: helpers on stools next to the desk. */
  helpers: SessionView[]
  /** Newest subagents of all the user's sessions, at most MAX_VISIBLE_SUBAGENTS. */
  subagents: SubagentView[]
  /** Subagents beyond the visible ones ("+N"). */
  overflow: number
}

const newestFirst = (a: { lastEventAt: string; key: string }, b: { lastEventAt: string; key: string }) =>
  Date.parse(b.lastEventAt) - Date.parse(a.lastEventAt) || a.key.localeCompare(b.key)

export function buildDeskModel(
  userId: number,
  sessions: Iterable<SessionView>,
  subagents: Iterable<SubagentView>,
): DeskModel {
  const own = [...sessions].filter(s => s.userId === userId).sort(newestFirst)
  const sessionKeys = new Set(own.map(s => s.key))
  // Subagents whose session is not known yet (orphans) stay off the desk until it arrives.
  const helpers = [...subagents].filter(a => sessionKeys.has(a.sessionKey)).sort(newestFirst)
  return {
    main: own[0],
    helpers: own.slice(1),
    subagents: helpers.slice(0, MAX_VISIBLE_SUBAGENTS),
    overflow: Math.max(0, helpers.length - MAX_VISIBLE_SUBAGENTS),
  }
}
