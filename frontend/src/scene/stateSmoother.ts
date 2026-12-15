import type { Look } from '../office/look'

/** A library visit must last this long before the character walks to a shelf... */
export const LIBRARY_MIN_MS = 1000
/**
 * ...unless it is the second one within this time after the previous one ended (a run of short
 * Read/Grep calls). 2 s is a first guess, to be tuned after a test with live Claude Code.
 */
export const LIBRARY_REPEAT_MS = 2000
/** The character walks back from the shelf this long after the last library state (≥ 1 s). */
export const LIBRARY_RETURN_MS = 2500
/**
 * Being on the phone lasts at least this long on screen, or quick calls (MCP) would only flicker. A library
 * visit may follow and wait LIBRARY_MIN_MS more, so both together must fit in MAX_LAG_MS.
 */
export const PHONE_MIN_MS = 2000
const PHONE: readonly Look[] = ['phoneCall', 'phoneText']
/** The state on screen is always one the store had at most this long ago. */
export const MAX_LAG_MS = 3000

/**
 * Smooths the store state of one character for the screen (spec §8.3): a short library visit
 * (e.g. a 200 ms Read) does not send the character to a shelf, and once there it does not walk back
 * between quick reads. A phone stays in the hand for a moment, unless the person has to ask for a
 * decision. All other changes are shown at once. Pure: time is passed in (ms).
 */
export class StateSmoother {
  private shown: Look
  private store: Look
  /** When the store entered library (while it is library). */
  private libraryStart?: number
  /** When the store last stopped being library. */
  private libraryEnd?: number
  /** Whether the current library visit followed an earlier one within LIBRARY_REPEAT_MS. */
  private repeated = false
  /** Until when a phone that is on screen stays there. */
  private phoneUntil = 0

  constructor(initial: Look, now: number) {
    this.store = initial
    this.shown = initial
    this.show(initial, now)
    if (initial === 'library') this.libraryStart = now
  }

  /** A new state from the store, at time `now`. */
  observe(state: Look, now: number): void {
    if (state === this.store) return
    if (state === 'library') {
      this.repeated = this.libraryEnd !== undefined && now - this.libraryEnd <= LIBRARY_REPEAT_MS
      this.libraryStart = now
    } else if (this.store === 'library') {
      this.libraryEnd = now
      this.libraryStart = undefined
    }
    this.store = state
    if (state === this.shown) this.show(state, now)
    this.resolve(now)
  }

  /** The state to show at time `now`. */
  current(now: number): Look {
    this.resolve(now)
    return this.shown
  }

  /** When the shown state may change without a new observation (for scheduling), if ever. */
  nextChangeAt(): number | undefined {
    if (this.store === 'library' && this.shown !== 'library' && this.libraryStart !== undefined)
      return this.libraryStart + LIBRARY_MIN_MS
    if (this.store !== 'library' && this.shown === 'library' && this.libraryEnd !== undefined)
      return this.libraryEnd + LIBRARY_RETURN_MS
    if (this.store !== 'library' && this.store !== this.shown && PHONE.includes(this.shown)) return this.phoneUntil
    return undefined
  }

  private show(look: Look, now: number) {
    this.shown = look
    if (PHONE.includes(look)) this.phoneUntil = now + PHONE_MIN_MS
  }

  private resolve(now: number) {
    if (this.store === 'library') {
      if (this.shown === 'library') return
      if (this.repeated || now - this.libraryStart! >= LIBRARY_MIN_MS) this.shown = 'library'
      return
    }
    if (this.shown === 'library' && this.libraryEnd !== undefined && now - this.libraryEnd < LIBRARY_RETURN_MS) return
    if (this.store === this.shown) return
    if (PHONE.includes(this.shown) && this.store !== 'waiting' && now < this.phoneUntil) return
    this.show(this.store, now)
  }
}
