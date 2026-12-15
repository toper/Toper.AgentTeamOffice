import type { Doing, SessionView, SubagentView, UserView } from '../api/types'
import { buildDeskModel, MAX_VISIBLE_SUBAGENTS } from '../office/deskModel'
import { lookOf, type Look } from '../office/look'
import { isCharacterName, type CharacterName } from './assets'
import { CHARACTER_SCALE, type DeskSlot, type Point } from './layout'

/** Subagents are drawn smaller than people (spec §8.2: "mniejsze postacie"). */
export const SUBAGENT_SCALE = 0.75 * CHARACTER_SCALE
/** Subagents wear a lighter shade of the user's colour: this far towards white. */
export const SUBAGENT_LIGHTEN = 0.35
/** Every other subagent on the arc has its name tag this much higher. */
const SUBAGENT_TAG_LIFT = 0.32

export interface CharacterPlan {
  /** Session key (main, helper) or subagent key. */
  id: string
  kind: 'main' | 'helper' | 'subagent'
  /** The only text shown over the character: the person's name, or the agent type of a subagent. */
  name: string
  look: Look
  /** The last thing that happened to it and how many there were: shown for a moment when the count grows. */
  signal: string | null
  signalSeq: number
  /** The session a subagent works for (the character that gives it its task). */
  owner?: string
  /** Where the character belongs: on the chair (main), beside it (helper) or on the arc (subagent). */
  home: Point
  facing: number
  /** The main character sits on the chair at home. */
  seated: boolean
  scale: number
  tint: 'base' | 'light'
  /** The user's colour (the ring under the character); `tint: 'light'` lightens it. */
  color: string
  model: CharacterName
  /** Extra height of the name tag (neighbouring subagents alternate, so their tags do not collide). */
  tagLift?: number
}

/** What a desk remembers between plans so characters do not swap places on every event. */
export interface DeskMemory {
  main?: string
  helpers: Map<string, number>
  subagents: Map<string, number>
}

export interface DeskPlan {
  characters: CharacterPlan[]
  /** Subagents beyond the visible ones ("+N"). */
  overflow: number
  memory: DeskMemory
}

/** The model of everyone who has not chosen one (the man in the white shirt). */
export const DEFAULT_CHARACTER: CharacterName = 'business-male-06'

/** The character model of a user: the chosen one when this client knows it, else the default. */
export function modelFor(chosen?: string | null): CharacterName {
  return isCharacterName(chosen) ? chosen : DEFAULT_CHARACTER
}

/** `#rrggbb` moved `amount` (0–1) of the way towards white. */
export function lighten(hex: string, amount: number): string {
  const channels = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))
  return `#${channels.map(c => Math.round(c + (255 - c) * amount).toString(16).padStart(2, '0')).join('')}`
}

/**
 * How characters appear in a sync: the first sync with live office data (the snapshot) places
 * everyone where they belong; after it, newcomers come in through the door. Syncs before any data
 * (e.g. models loaded before the snapshot) place and do not count.
 */
export function syncArrivals(placed: boolean, hasOffice: boolean): { mode: 'place' | 'enter'; placed: boolean } {
  return { mode: placed ? 'enter' : 'place', placed: placed || hasOffice }
}

/** Spot indices, the middle of the arc first (so a single subagent stands right behind the chair). */
function fillOrder(count: number): number[] {
  const middle = (count - 1) / 2
  return [...Array(count).keys()].sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle) || a - b)
}

/**
 * Spot per id: ids that had a spot keep it (as long as they exist, even when others get newer); free
 * spots go to the remaining ids, newest first. Ids that do not fit get none.
 */
function assignSpots(newestFirst: string[], previous: Map<string, number>, count: number): Map<string, number> {
  const spots = new Map<string, number>()
  const used = new Set<number>()
  for (const id of newestFirst) {
    const spot = previous.get(id)
    if (spot !== undefined && spot < count && !used.has(spot)) {
      spots.set(id, spot)
      used.add(spot)
    }
  }
  const free = fillOrder(count).filter(i => !used.has(i))
  for (const id of newestFirst) if (!spots.has(id) && free.length) spots.set(id, free.shift()!)
  return spots
}

const doingOf = (d: Doing) => ({ look: lookOf(d), signal: d.signal ?? null, signalSeq: d.signalSeq ?? 0 })

const newestFirst = (a: { lastEventAt: string; key: string }, b: { lastEventAt: string; key: string }) =>
  Date.parse(b.lastEventAt) - Date.parse(a.lastEventAt) || a.key.localeCompare(b.key)

/**
 * Who is at a user's desk: the main character (the freshest active session) on the chair, other
 * sessions as helpers beside it, up to MAX_VISIBLE_SUBAGENTS subagents on the arc behind it and
 * "+N" for the rest. `previous` (the last plan's memory) keeps the main character and the spots
 * stable: the main session changes only when it goes idle while another one works or when it
 * ends, and helpers/subagents keep their spots.
 */
export function planCharacters(
  user: UserView,
  sessions: Iterable<SessionView>,
  subagents: Iterable<SubagentView>,
  slot: DeskSlot,
  previous: DeskMemory = { helpers: new Map(), subagents: new Map() },
): DeskPlan {
  const allSubagents = [...subagents]
  const model = buildDeskModel(user.id, sessions, allSubagents)
  const own = model.main ? [model.main, ...model.helpers] : []
  const kept = own.find(s => s.key === previous.main)
  const active = own.find(s => s.state !== 'idle')
  const main = kept && (kept.state !== 'idle' || !active) ? kept : (active ?? own[0])
  const memory: DeskMemory = { main: main?.key, helpers: new Map(), subagents: new Map() }
  if (!main) return { characters: [], overflow: 0, memory }

  const base = { color: user.color, model: modelFor(user.character) }
  const characters: CharacterPlan[] = [
    {
      ...base,
      id: main.key,
      kind: 'main',
      name: user.displayName,
      ...doingOf(main),
      home: slot.sitPosition,
      facing: slot.facing,
      seated: true,
      scale: CHARACTER_SCALE,
      tint: 'base',
    },
  ]

  const helpers = own.filter(s => s !== main)
  memory.helpers = assignSpots(helpers.map(s => s.key), previous.helpers, slot.helperSpots.length)
  for (const s of helpers) {
    const spot = slot.helperSpots[memory.helpers.get(s.key) ?? -1]
    if (!spot) continue
    characters.push({
      ...base,
      id: s.key,
      kind: 'helper',
      name: user.displayName,
      ...doingOf(s),
      home: spot.position,
      facing: spot.facing,
      seated: false,
      scale: CHARACTER_SCALE,
      tint: 'base',
    })
  }

  const keys = new Set(own.map(s => s.key))
  const attached = allSubagents.filter(a => keys.has(a.sessionKey)).sort(newestFirst)
  memory.subagents = assignSpots(
    attached.map(a => a.key),
    previous.subagents,
    Math.min(MAX_VISIBLE_SUBAGENTS, slot.subagentSpots.length),
  )
  for (const a of attached) {
    const index = memory.subagents.get(a.key) ?? -1
    const spot = slot.subagentSpots[index]
    if (!spot) continue
    characters.push({
      // A subagent is a clone of its owner (same model from base), smaller and with a lighter ring.
      ...base,
      tagLift: index % 2 ? SUBAGENT_TAG_LIFT : 0,
      id: a.key,
      kind: 'subagent',
      name: a.agentType ?? 'agent',
      ...doingOf(a),
      owner: a.sessionKey,
      home: spot.position,
      facing: spot.facing,
      seated: false,
      scale: SUBAGENT_SCALE,
      tint: 'light',
    })
  }

  return { characters, overflow: attached.length - memory.subagents.size, memory }
}
