import type { AdminKey, AdminUser } from '../api/types'
import { statusMessage } from '../errors'

// Mirrors the validation of Admin/AdminEndpoints.cs (the server still enforces it).
const minPasswordLength = 10
const maxPasswordLength = 256
const maxLoginLength = 64
const maxDisplayNameLength = 100
const colorPattern = /^#[0-9A-Fa-f]{6}$/

export interface UserForm {
  login: string
  displayName: string
  password: string
  color: string
  desk: number | null
  isAdmin: boolean
  isActive: boolean
}

export type UserFormErrors = Partial<Record<keyof UserForm | 'form', string>>

export interface UserFormContext {
  mode: 'create' | 'edit'
  deskCount: number
  users: readonly AdminUser[]
  /** Id of the edited user (null when creating). */
  editingId: number | null
  /** Id of the logged-in admin. */
  selfId: number | null
}

export interface DeskOption {
  value: number | null
  label: string
  occupiedBy: string | null
}

export function emptyUserForm(): UserForm {
  return { login: '', displayName: '', password: '', color: '#4a90d9', desk: null, isAdmin: false, isActive: true }
}

export function userToForm(u: AdminUser): UserForm {
  return { login: u.login, displayName: u.displayName, password: '', color: u.color, desk: u.desk, isAdmin: u.isAdmin, isActive: u.isActive }
}

const occupant = (users: readonly AdminUser[], desk: number, editingId: number | null) =>
  users.find(u => u.desk === desk && u.id !== editingId)

/** "No desk" followed by desks 1..deskCount; desks of other users are marked (the edited user's own desk is not). */
export function deskOptions(deskCount: number, users: readonly AdminUser[], editingId: number | null): DeskOption[] {
  const options: DeskOption[] = [{ value: null, label: 'brak biurka', occupiedBy: null }]
  for (let desk = 1; desk <= deskCount; desk++) {
    const other = occupant(users, desk, editingId)?.displayName ?? null
    options.push({ value: desk, label: other ? `Biurko ${desk} (zajęte: ${other})` : `Biurko ${desk}`, occupiedBy: other })
  }
  return options
}

const passwordError = (p: string) =>
  p.length < minPasswordLength || p.length > maxPasswordLength
    ? `Hasło musi mieć od ${minPasswordLength} do ${maxPasswordLength} znaków.`
    : null

export function validateUserForm(form: UserForm, ctx: UserFormContext): UserFormErrors {
  const errors: UserFormErrors = {}
  if (ctx.mode === 'create') {
    const login = form.login.trim()
    if (login === '') errors.login = 'Podaj login.'
    else if (login.length > maxLoginLength) errors.login = `Login może mieć najwyżej ${maxLoginLength} znaki.`
    const password = passwordError(form.password)
    if (password) errors.password = password
  }

  const name = form.displayName.trim()
  if (name === '') errors.displayName = 'Podaj imię.'
  else if (name.length > maxDisplayNameLength) errors.displayName = `Imię może mieć najwyżej ${maxDisplayNameLength} znaków.`

  if (!colorPattern.test(form.color)) errors.color = 'Kolor musi mieć postać #RRGGBB.'

  if (form.desk !== null) {
    const other = occupant(ctx.users, form.desk, ctx.editingId)
    if (form.desk < 1 || form.desk > ctx.deskCount) errors.desk = `Wybierz biurko od 1 do ${ctx.deskCount}.`
    else if (other) errors.desk = `Biurko ${form.desk} jest zajęte przez: ${other.displayName}.`
  }

  if (ctx.mode === 'edit' && ctx.editingId !== null && ctx.editingId === ctx.selfId) {
    if (!form.isActive) errors.isActive = 'Nie możesz dezaktywować własnego konta.'
    if (!form.isAdmin) errors.isAdmin = 'Nie możesz odebrać sobie uprawnień administratora.'
  }
  return errors
}

/**
 * Maps a failed save to field errors. 409 on edit is a taken name of a plugin account when the server
 * sends `{ "error": "name_taken" }` (`code`), otherwise (bare 409) a taken desk; on create it is a taken
 * login or (if a desk was chosen) a desk taken meanwhile.
 */
export function userSaveErrors(status: number, form: UserForm, ctx: UserFormContext, code: string | null = null): UserFormErrors {
  if (status === 409) {
    if (ctx.mode === 'edit') {
      return code === 'name_taken'
        ? { displayName: 'To imię jest już zajęte.' }
        : { desk: 'Biurko zostało właśnie zajęte. Odśwież listę.' }
    }
    if (form.desk === null) return { login: 'Login jest już zajęty.' }
    const both = 'Login jest już zajęty albo biurko zostało właśnie zajęte.'
    return { login: both, desk: both }
  }
  if (status === 400) return { form: 'Serwer odrzucił dane. Sprawdź pola.' }
  if (status === 404) return { form: 'Użytkownik nie istnieje. Odśwież listę.' }
  return { form: statusMessage(status, 'Nie udało się zapisać') }
}

export function validateResetPassword(password: string): string | null {
  return passwordError(password)
}

/** Active users without a desk (they do not appear in the office), ordered by id. */
export function usersWithoutDesk(users: readonly AdminUser[]): AdminUser[] {
  return users.filter(u => u.isActive && u.desk === null).sort((a, b) => a.id - b.id)
}

/** Confirmation before revoking a key; a plugin key only forces re-enrollment, so the text says how to cut a person off. */
export function revokeKeyConfirmText(k: AdminKey): string {
  const question = `Unieważnić klucz „${k.name}” użytkownika ${k.userDisplayName}?`
  if (!k.isPluginAccount) return question
  return `${question} To klucz z pluginu: unieważnienie wymusi ponowną rejestrację (plugin sam dostanie nowy klucz). Żeby odciąć osobę, zablokuj konto.`
}
