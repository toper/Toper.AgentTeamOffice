import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, HttpError } from '../src/api/http'
import { errorCode, errorMessage, errorStatus } from '../src/errors'

describe('errors', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('error_code_comes_from_the_json_error_body_and_is_null_without_one', async () => {
    const failWith = async (response: Response) => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response))
      return api('/api/x', { method: 'PUT', body: {} }).catch((e: unknown) => e)
    }
    const named = await failWith(new Response('{"error":"name_taken"}', { status: 409, headers: { 'Content-Type': 'application/json' } }))
    expect(errorStatus(named)).toBe(409)
    expect(errorCode(named)).toBe('name_taken')
    expect(errorCode(await failWith(new Response(null, { status: 409 })))).toBeNull()
    expect(errorCode(await failWith(new Response('<html>', { status: 502 })))).toBeNull()
    expect(errorCode(new TypeError('Failed to fetch'))).toBeNull()
  })

  it('status_is_0_for_network_errors', () => {
    expect(errorStatus(new HttpError(409))).toBe(409)
    expect(errorStatus(new TypeError('Failed to fetch'))).toBe(0)
  })

  it('message_says_server_unavailable_for_network_errors_and_shows_status_otherwise', () => {
    expect(errorMessage(new TypeError('Failed to fetch'), 'Nie udało się unieważnić klucza')).toBe('Serwer niedostępny, spróbuj ponownie.')
    expect(errorMessage(new HttpError(500), 'Nie udało się unieważnić klucza')).toBe('Nie udało się unieważnić klucza (HTTP 500).')
  })
})
