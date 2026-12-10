import { describe, expect, it } from 'vitest'
import { HttpError } from '../src/api/http'
import { errorMessage, errorStatus } from '../src/errors'

describe('errors', () => {
  it('status_is_0_for_network_errors', () => {
    expect(errorStatus(new HttpError(409))).toBe(409)
    expect(errorStatus(new TypeError('Failed to fetch'))).toBe(0)
  })

  it('message_says_server_unavailable_for_network_errors_and_shows_status_otherwise', () => {
    expect(errorMessage(new TypeError('Failed to fetch'), 'Nie udało się unieważnić klucza')).toBe('Serwer niedostępny, spróbuj ponownie.')
    expect(errorMessage(new HttpError(500), 'Nie udało się unieważnić klucza')).toBe('Nie udało się unieważnić klucza (HTTP 500).')
  })
})
