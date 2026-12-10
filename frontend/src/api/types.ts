// Wire shapes mirrored from the server (Office/OfficeModels.cs, Office/OfficeBroadcaster.cs,
// Auth/AuthEndpoints.cs). JSON is camelCase; DateTimeOffset arrives as an ISO 8601 string.

export type ActorState = 'computer' | 'library' | 'thinking' | 'waiting' | 'idle'

export interface SessionView {
  key: string
  userId: number
  sessionId: string
  folder: string | null
  branch: string | null
  title: string | null
  state: ActorState
  lastEventAt: string
}

export interface SubagentView {
  key: string
  sessionKey: string
  userId: number
  agentId: string
  agentType: string | null
  state: ActorState
  lastEventAt: string
}

export interface UserView {
  id: number
  displayName: string
  color: string
  desk: number | null
}

export interface OfficeSnapshot {
  deskCount: number
  users: UserView[]
  sessions: SessionView[]
  subagents: SubagentView[]
}

/** Hub delta event names and their payloads (OfficeBroadcaster.Payload). */
export interface OfficeDeltas {
  sessionUpdated: SessionView
  sessionRemoved: { key: string }
  subagentUpdated: SubagentView
  subagentRemoved: { key: string }
  userUpdated: UserView
  userRemoved: { userId: number }
}

export type OfficeDeltaKind = keyof OfficeDeltas

export const officeDeltaKinds: readonly OfficeDeltaKind[] = [
  'sessionUpdated',
  'sessionRemoved',
  'subagentUpdated',
  'subagentRemoved',
  'userUpdated',
  'userRemoved',
]

/** GET /api/auth/me */
export interface Me {
  id: number
  login: string
  displayName: string
  color: string
  desk: number | null
  isAdmin: boolean
}
