// Runtime shape guards for hub payloads (mirror of ./types.ts). Wire data is untrusted: the
// store only accepts values that pass these checks. Nullable fields may be null or absent.
import type { ActorState, OfficeDeltaKind, OfficeDeltas, OfficeSnapshot, SessionView, SubagentView, UserView } from './types'

const actorStates: readonly string[] = ['computer', 'library', 'thinking', 'waiting', 'idle']

type Obj = Record<string, unknown>

export const isObject = (v: unknown): v is Obj => typeof v === 'object' && v !== null

const isStr = (v: unknown): v is string => typeof v === 'string'
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const isOptStr = (v: unknown) => v === undefined || v === null || isStr(v)
const isOptNum = (v: unknown) => v === undefined || v === null || isNum(v)
const isState = (v: unknown): v is ActorState => isStr(v) && actorStates.includes(v)

const isDoing = (v: Obj) => isState(v.state) && isOptStr(v.activity) && isOptStr(v.signal) && isOptNum(v.signalSeq)

export function isSessionView(v: unknown): v is SessionView {
  return (
    isObject(v) &&
    isStr(v.key) &&
    isNum(v.userId) &&
    isStr(v.sessionId) &&
    isDoing(v) &&
    isStr(v.lastEventAt)
  )
}

export function isSubagentView(v: unknown): v is SubagentView {
  return (
    isObject(v) &&
    isStr(v.key) &&
    isStr(v.sessionKey) &&
    isNum(v.userId) &&
    isStr(v.agentId) &&
    isOptStr(v.agentType) &&
    isDoing(v) &&
    isStr(v.lastEventAt)
  )
}

export function isUserView(v: unknown): v is UserView {
  return isObject(v) && isNum(v.id) && isStr(v.displayName) && isStr(v.color) && isOptNum(v.desk) && isOptStr(v.character)
}

const isKeyPayload = (v: unknown): v is { key: string } => isObject(v) && isStr(v.key)
const isUserIdPayload = (v: unknown): v is { userId: number } => isObject(v) && isNum(v.userId)
const isDeskCountPayload = (v: unknown): v is { deskCount: number } => isObject(v) && Number.isInteger(v.deskCount) && (v.deskCount as number) >= 0

export const deltaGuards: { [K in OfficeDeltaKind]: (v: unknown) => v is OfficeDeltas[K] } = {
  sessionUpdated: isSessionView,
  sessionRemoved: isKeyPayload,
  subagentUpdated: isSubagentView,
  subagentRemoved: isKeyPayload,
  userUpdated: isUserView,
  userRemoved: isUserIdPayload,
  deskCountChanged: isDeskCountPayload,
}

/** Keeps only the items that pass `guard`; a non-array yields an empty list. */
export function validItems<T>(items: unknown, guard: (v: unknown) => v is T): T[] {
  return Array.isArray(items) ? items.filter(guard) : []
}

/** Normalises an untrusted snapshot, dropping invalid items. Returns null when it is not an object. */
export function sanitizeSnapshot(s: unknown): OfficeSnapshot | null {
  if (!isObject(s)) return null
  return {
    deskCount: isNum(s.deskCount) ? s.deskCount : 0,
    users: validItems(s.users, isUserView),
    sessions: validItems(s.sessions, isSessionView),
    subagents: validItems(s.subagents, isSubagentView),
  }
}
