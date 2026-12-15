import type { ActorActivity, ActorState, Doing } from '../api/types'

/** How a character looks in the office: its state, refined by what exactly it does. */
export type Look = ActorState | 'phoneCall' | 'phoneText' | 'tidy' | 'blocked'

/** An activity changes the look only together with the state it belongs to. */
const REFINED: Record<ActorActivity, { state: ActorState; look: Look }> = {
  web: { state: 'library', look: 'phoneCall' },
  mcp: { state: 'computer', look: 'phoneText' },
  compact: { state: 'thinking', look: 'tidy' },
  blocked: { state: 'idle', look: 'blocked' },
}

export function lookOf({ state, activity }: Doing): Look {
  const refined = activity && Object.hasOwn(REFINED, activity) ? REFINED[activity as ActorActivity] : undefined
  return refined?.state === state ? refined.look : state
}

/** For the text version of the office. */
export const LOOK_LABELS: Record<Look, string> = {
  computer: 'przy komputerze',
  library: 'w bibliotece',
  thinking: 'myśli',
  waiting: 'czeka na decyzję',
  idle: 'bezczynny',
  phoneCall: 'szuka w internecie',
  phoneText: 'korzysta z zewnętrznego narzędzia',
  tidy: 'porządkuje kontekst',
  blocked: 'zatrzymany przez błąd lub limit',
}
