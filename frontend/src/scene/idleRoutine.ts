/** What someone with nothing to do is up to. */
export type IdleAct = 'idle' | 'coffee' | 'yawn'

/** The first coffee comes this long after the last work (plus up to COFFEE_SPREAD_MS, different for everyone). */
export const COFFEE_AFTER_MS = 90_000
export const COFFEE_SPREAD_MS = 60_000
/** A coffee break, the walk there included. */
export const COFFEE_MS = 45_000
/** After the coffee: a yawn every so often... */
export const YAWN_EVERY_MS = 50_000
export const YAWN_MS = 6_000
/** ...and another coffee this long after the previous one began. */
export const COFFEE_EVERY_MS = 8 * 60_000

/** A number from 0 to 1 that is always the same for an id, so people do not all get up at once. */
export function spreadOf(id: string): number {
  let hash = 2166136261
  for (const letter of id) hash = Math.imul(hash ^ letter.charCodeAt(0), 16777619)
  // Ids differ mostly at the end, which barely reaches the high bits: mix before taking them.
  hash = Math.imul(hash ^ (hash >>> 15), 2246822507)
  return ((hash ^ (hash >>> 13)) >>> 0) / 2 ** 32
}

/** What to do after `idleMs` without work. Pure: the same answer for the same moment. */
export function idleAct(idleMs: number, spread: number): IdleAct {
  const sinceCoffee = idleMs - COFFEE_AFTER_MS - spread * COFFEE_SPREAD_MS
  if (sinceCoffee < 0) return 'idle'
  const inRound = sinceCoffee % COFFEE_EVERY_MS
  if (inRound < COFFEE_MS) return 'coffee'
  // The yawn ends each stretch, so nobody yawns right after the coffee.
  return (inRound - COFFEE_MS) % YAWN_EVERY_MS >= YAWN_EVERY_MS - YAWN_MS ? 'yawn' : 'idle'
}
