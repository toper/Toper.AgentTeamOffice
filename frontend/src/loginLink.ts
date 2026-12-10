const TOKEN = /^[A-Za-z0-9_-]{16,128}$/

/** Token of a one-time login link from `location.hash` ("#<token>"); null when there is none or it is malformed. */
export function takeLinkToken(hash: string): string | null {
  if (!hash.startsWith('#')) return null
  const token = hash.slice(1)
  return TOKEN.test(token) ? token : null
}
