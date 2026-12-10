import type { HookOs } from '../api/types'
import { statusMessage } from '../errors'

/** Mirrors ProfileEndpoints.MinPasswordLength. */
export const minPasswordLength = 10
const maxKeyNameLength = 100

export interface PasswordChange {
  current: string
  next: string
  repeat: string
}

export type PasswordChangeErrors = Partial<Record<keyof PasswordChange | 'form', string>>

export function validatePasswordChange(p: PasswordChange): PasswordChangeErrors {
  const errors: PasswordChangeErrors = {}
  if (p.current === '') errors.current = 'Podaj obecne hasło.'
  if (p.next.length < minPasswordLength) errors.next = `Nowe hasło musi mieć co najmniej ${minPasswordLength} znaków.`
  if (p.repeat !== p.next) errors.repeat = 'Hasła nie są takie same.'
  return errors
}

/** The fields are validated client-side first, so a 400 from the server means the current password was wrong. */
export function passwordChangeErrors(status: number): PasswordChangeErrors {
  return status === 400 ? { current: 'Nieprawidłowe obecne hasło.' } : { form: statusMessage(status, 'Nie udało się zmienić hasła') }
}

export function validateKeyName(name: string): string | null {
  const trimmed = name.trim()
  if (trimmed === '') return 'Podaj nazwę klucza.'
  if (trimmed.length > maxKeyNameLength) return `Nazwa może mieć najwyżej ${maxKeyNameLength} znaków.`
  return null
}

export const hookOsOptions: readonly { value: HookOs; label: string }[] = [
  { value: 'windows', label: 'Windows' },
  { value: 'unix', label: 'macOS / Linux' },
]

/** Same-origin download path (the endpoint needs the login cookie). */
export function hookScriptPath(os: HookOs): string {
  return os === 'windows' ? '/hooks/ato-hook.ps1' : '/hooks/ato-hook.sh'
}

export function defaultHookOs(platform: string): HookOs {
  return /win/i.test(platform) && !/darwin/i.test(platform) ? 'windows' : 'unix'
}
