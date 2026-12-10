import { describe, expect, it } from 'vitest'
import { linkLoginErrorMessage, takeLinkToken } from '../src/loginLink'

describe('takeLinkToken', () => {
  it('takeLinkToken_reads_fragment', () => {
    const token = 'Ab3_-xYz0123456789abcdefghijklmnopqrstuvwx' // 43 characters, like the server's
    expect(takeLinkToken('#' + token)).toBe(token)
    expect(takeLinkToken('#' + 'a'.repeat(16))).toBe('a'.repeat(16))
    expect(takeLinkToken('#' + 'a'.repeat(128))).toBe('a'.repeat(128))
  })

  it('takeLinkToken_rejects_empty_and_malformed', () => {
    for (const hash of ['', '#', '#abc', '#' + 'a'.repeat(15), '#' + 'a'.repeat(129), '#abc def ghi jkl mno', '#token=abcdefghijklmnopq', '#ąbcdefghijklmnopq', 'abcdefghijklmnopq']) {
      expect(takeLinkToken(hash)).toBeNull()
    }
  })
})

describe('linkLoginErrorMessage', () => {
  it('linkLoginErrorMessage_maps_401_429_and_other_failures', () => {
    expect(linkLoginErrorMessage(401)).toBe('Link wygasł, wygeneruj nowy w Claude Code')
    expect(linkLoginErrorMessage(429)).toBe('Za dużo prób logowania. Spróbuj ponownie za chwilę.')
    expect(linkLoginErrorMessage(0)).toBe('Serwer niedostępny, spróbuj ponownie.')
    expect(linkLoginErrorMessage(503)).toBe('Serwer niedostępny, spróbuj ponownie.')
  })
})
