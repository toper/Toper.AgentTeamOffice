import { describe, expect, it } from 'vitest'
import {
  defaultHookOs,
  hookScriptPath,
  passwordChangeErrors,
  validateKeyName,
  validatePasswordChange,
} from '../src/profile/profileLogic'
import { formatDateTime, keyStatus } from '../src/keys'

describe('profile logic', () => {
  it('password_change_requires_current_min_length_and_matching_repeat', () => {
    expect(validatePasswordChange({ current: '', next: 'short', repeat: 'other' })).toEqual({
      current: 'Podaj obecne hasło.',
      next: 'Nowe hasło musi mieć co najmniej 10 znaków.',
      repeat: 'Hasła nie są takie same.',
    })
    expect(validatePasswordChange({ current: 'x', next: '0123456789', repeat: '0123456789' })).toEqual({})
  })

  it('password_change_400_means_wrong_current_password', () => {
    expect(passwordChangeErrors(400)).toEqual({ current: 'Nieprawidłowe obecne hasło.' })
    expect(passwordChangeErrors(500)).toEqual({ form: 'Nie udało się zmienić hasła (HTTP 500).' })
    expect(passwordChangeErrors(0)).toEqual({ form: 'Serwer niedostępny, spróbuj ponownie.' })
  })

  it('key_name_is_required_and_at_most_100_chars_after_trim', () => {
    expect(validateKeyName('   ')).toBe('Podaj nazwę klucza.')
    expect(validateKeyName('a'.repeat(101))).toBe('Nazwa może mieć najwyżej 100 znaków.')
    expect(validateKeyName(` ${'a'.repeat(100)} `)).toBeNull()
  })

  it('hook_script_path_is_relative_per_os', () => {
    expect(hookScriptPath('windows')).toBe('/hooks/ato-hook.ps1')
    expect(hookScriptPath('unix')).toBe('/hooks/ato-hook.sh')
  })

  it('default_hook_os_follows_the_browser_platform', () => {
    expect(defaultHookOs('Win32')).toBe('windows')
    expect(defaultHookOs('MacIntel')).toBe('unix')
    expect(defaultHookOs('Linux x86_64')).toBe('unix')
  })

  it('key_status_and_dates', () => {
    expect(keyStatus({ revokedAt: null })).toBe('aktywny')
    expect(keyStatus({ revokedAt: '2026-12-10T10:00:00+00:00' })).toBe('unieważniony')
    expect(formatDateTime(null)).toBe('—')
    expect(formatDateTime('2026-12-10T10:00:00+00:00')).toMatch(/2026/)
  })
})
