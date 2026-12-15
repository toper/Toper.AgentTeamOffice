// Wire shapes mirrored from the server (Office/OfficeModels.cs, Office/OfficeBroadcaster.cs,
// Auth/AuthEndpoints.cs). JSON is camelCase; DateTimeOffset arrives as an ISO 8601 string.

export type ActorState = 'computer' | 'library' | 'thinking' | 'waiting' | 'idle'

/** What exactly the actor does within its state; null/absent when the state says it all. */
export type ActorActivity = 'web' | 'mcp' | 'compact' | 'blocked'

/** Something that just happened, shown for a moment. */
export type ActorSignal = 'toolFailed' | 'turnDone' | 'taskDone'

/** Newer servers may send values this client does not know: they are plain strings, unknown ones are ignored. */
export interface Doing {
  state: ActorState
  activity?: ActorActivity | (string & {}) | null
  /** The last signal; `signalSeq` counts them, so a new one is a higher count. */
  signal?: ActorSignal | (string & {}) | null
  signalSeq?: number
}

export interface SessionView extends Doing {
  key: string
  userId: number
  sessionId: string
  lastEventAt: string
}

export interface SubagentView extends Doing {
  key: string
  sessionKey: string
  userId: number
  agentId: string
  agentType: string | null
  lastEventAt: string
}

export interface UserView {
  id: number
  displayName: string
  color: string
  desk: number | null
  /** Chosen character model id; null/absent = picked from the id (scene/characterPlan.ts modelFor). */
  character?: string | null
}

/** One chat message (Office/ChatLog.cs). `guest`: written from the shared view-only account. */
export interface ChatMessage {
  id: number
  author: string
  color: string
  guest: boolean
  text: string
  at: string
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
  /** The office grew or shrank (it has desks for every account that holds one). */
  deskCountChanged: { deskCount: number }
}

export type OfficeDeltaKind = keyof OfficeDeltas

export const officeDeltaKinds: readonly OfficeDeltaKind[] = [
  'sessionUpdated',
  'sessionRemoved',
  'subagentUpdated',
  'subagentRemoved',
  'userUpdated',
  'userRemoved',
  'deskCountChanged',
]

/** GET /api/auth/me */
export interface Me {
  id: number
  login: string
  displayName: string
  color: string
  desk: number | null
  /** Chosen character model id, null = default (picked from the id). */
  character: string | null
  isAdmin: boolean
  /** Account created by the plugin: no password, keys come from the plugin. */
  isPluginAccount: boolean
  /** Shared view-only account (no database record): sees only the live office. */
  isViewer: boolean
}

/** GET /api/profile/keys (one item) */
export interface ApiKeyView {
  id: number
  name: string
  prefix: string
  createdAt: string
  lastUsedAt: string | null
  revokedAt: string | null
}

/** POST /api/profile/keys: the plaintext key is returned only here, once. */
export interface CreatedKey {
  id: number
  name: string
  prefix: string
  key: string
}

export type HookOs = 'windows' | 'unix'

/** POST /api/profile/hook-config */
export interface HookConfig {
  settingsJson: string
  scriptUrl: string
  instructions: string[]
}

/** GET /api/admin/users (one item) */
export interface AdminUser {
  id: number
  login: string
  displayName: string
  color: string
  desk: number | null
  /** Chosen character model id, null = default. */
  character: string | null
  isAdmin: boolean
  isActive: boolean
  keyCount: number
  /** Created by plugin enrollment: no password, never an admin. */
  isPluginAccount: boolean
}

/** GET /api/admin/keys (one item) */
export interface AdminKey extends ApiKeyView {
  userId: number
  userDisplayName: string
  /** The key belongs to a plugin account (the plugin re-enrolls after a revoke). */
  isPluginAccount: boolean
}
