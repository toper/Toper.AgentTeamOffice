import { serverUnavailableMessage, tooManyAttemptsMessage } from './errors'

export const linkExpiredMessage = 'Link wygasł, wygeneruj nowy w Claude Code'

const TOKEN = /^[A-Za-z0-9_-]{16,128}$/

/** Token of a one-time login link from `location.hash` ("#<token>"); null when there is none or it is malformed. */
export function takeLinkToken(hash: string): string | null {
  if (!hash.startsWith('#')) return null
  const token = hash.slice(1)
  return TOKEN.test(token) ? token : null
}

/** Message for a failed link login (`status` from errorStatus): 401 expired link, 429 too many attempts, else server unavailable. */
export function linkLoginErrorMessage(status: number): string {
  if (status === 401) return linkExpiredMessage
  if (status === 429) return tooManyAttemptsMessage
  return serverUnavailableMessage
}
