import { HttpError } from './api/http'

export const serverUnavailableMessage = 'Serwer niedostępny, spróbuj ponownie.'
/** 429 from a login endpoint (password or link). */
export const tooManyAttemptsMessage = 'Za dużo prób logowania. Spróbuj ponownie za chwilę.'

/** HTTP status of a failed api() call; 0 when the server could not be reached (network error). */
export function errorStatus(e: unknown): number {
  return e instanceof HttpError ? e.status : 0
}

/** `error` code from the JSON body of a failed api() call (e.g. "name_taken"); null when there was none. */
export function errorCode(e: unknown): string | null {
  return e instanceof HttpError ? e.code : null
}

/** "<action> (HTTP n)." or the server-unavailable message for network errors. */
export function errorMessage(e: unknown, action: string): string {
  return statusMessage(errorStatus(e), action)
}

export function statusMessage(status: number, action: string): string {
  return status === 0 ? serverUnavailableMessage : `${action} (HTTP ${status}).`
}
