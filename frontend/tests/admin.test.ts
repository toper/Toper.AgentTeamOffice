import { describe, expect, it } from 'vitest'
import type { AdminKey, AdminUser } from '../src/api/types'
import {
  deskOptions,
  emptyUserForm,
  revokeKeyConfirmText,
  userSaveErrors,
  usersWithoutDesk,
  userToForm,
  validateResetPassword,
  validateUserForm,
  type UserFormContext,
} from '../src/admin/adminLogic'

function adminUser(id: number, extra: Partial<AdminUser> = {}): AdminUser {
  return { id, login: `u${id}`, displayName: `Osoba ${id}`, color: '#336699', desk: null, character: null, isAdmin: false, isActive: true, keyCount: 0, isPluginAccount: false, ...extra }
}

const users = [adminUser(1, { desk: 1, isAdmin: true }), adminUser(2, { desk: 3 }), adminUser(3)]
const ctx = (extra: Partial<UserFormContext> = {}): UserFormContext => ({
  mode: 'edit',
  deskCount: 4,
  users,
  editingId: 3,
  selfId: 1,
  ...extra,
})

describe('admin logic', () => {
  it('desk_options_list_none_then_1_to_desk_count_marking_desks_of_other_users', () => {
    expect(deskOptions(4, users, 2)).toEqual([
      { value: null, label: 'brak biurka', occupiedBy: null },
      { value: 1, label: 'Biurko 1 (zajęte: Osoba 1)', occupiedBy: 'Osoba 1' },
      { value: 2, label: 'Biurko 2', occupiedBy: null },
      { value: 3, label: 'Biurko 3', occupiedBy: null }, // the edited user's own desk is free for them
      { value: 4, label: 'Biurko 4', occupiedBy: null },
    ])
    expect(deskOptions(2, users, null).map(o => o.occupiedBy)).toEqual([null, 'Osoba 1', null])
  })

  it('zero_desks_offers_only_no_desk_and_a_deskless_user_is_valid', () => {
    expect(deskOptions(0, [], null).map(o => o.value)).toEqual([null])
    expect(validateUserForm({ ...userToForm(adminUser(3)), desk: null }, ctx({ deskCount: 0, users: [] }))).toEqual({})
    expect(validateUserForm({ ...userToForm(adminUser(3)), desk: 1 }, ctx({ deskCount: 0, users: [] })).desk).toBeDefined()
  })

  it('create_form_validates_login_password_name_color_and_desk', () => {
    const form = { ...emptyUserForm(), login: ' ', password: 'short', displayName: '', color: 'red', desk: 1 }
    expect(validateUserForm(form, ctx({ mode: 'create', editingId: null }))).toEqual({
      login: 'Podaj login.',
      password: 'Hasło musi mieć od 10 do 256 znaków.',
      displayName: 'Podaj imię.',
      color: 'Kolor musi mieć postać #RRGGBB.',
      desk: 'Biurko 1 jest zajęte przez: Osoba 1.',
    })
    const ok = { ...emptyUserForm(), login: 'nowy', password: '0123456789', displayName: 'Nowy', desk: 2 }
    expect(validateUserForm(ok, ctx({ mode: 'create', editingId: null }))).toEqual({})
  })

  it('create_form_limits_lengths', () => {
    const form = { ...emptyUserForm(), login: 'l'.repeat(65), password: 'p'.repeat(257), displayName: 'n'.repeat(101) }
    expect(validateUserForm(form, ctx({ mode: 'create', editingId: null }))).toEqual({
      login: 'Login może mieć najwyżej 64 znaki.',
      password: 'Hasło musi mieć od 10 do 256 znaków.',
      displayName: 'Imię może mieć najwyżej 100 znaków.',
    })
  })

  it('edit_form_ignores_login_and_password_but_checks_desk_range', () => {
    const form = { ...userToForm(users[2]!), desk: 5 }
    expect(validateUserForm(form, ctx())).toEqual({ desk: 'Wybierz biurko od 1 do 4.' })
    expect(validateUserForm(userToForm(users[2]!), ctx())).toEqual({})
  })

  it('admin_cannot_deactivate_or_demote_themselves', () => {
    const form = { ...userToForm(users[0]!), isActive: false, isAdmin: false }
    expect(validateUserForm(form, ctx({ editingId: 1 }))).toEqual({
      isActive: 'Nie możesz dezaktywować własnego konta.',
      isAdmin: 'Nie możesz odebrać sobie uprawnień administratora.',
    })
  })

  it('save_409_maps_to_desk_on_edit_and_to_login_on_create', () => {
    const form = userToForm(users[2]!)
    expect(userSaveErrors(409, form, ctx())).toEqual({ desk: 'Biurko zostało właśnie zajęte. Odśwież listę.' })
    expect(userSaveErrors(409, { ...form, desk: null }, ctx({ mode: 'create', editingId: null }))).toEqual({
      login: 'Login jest już zajęty.',
    })
    expect(userSaveErrors(409, { ...form, desk: 2 }, ctx({ mode: 'create', editingId: null }))).toEqual({
      login: 'Login jest już zajęty albo biurko zostało właśnie zajęte.',
      desk: 'Login jest już zajęty albo biurko zostało właśnie zajęte.',
    })
  })

  it('save_409_name_taken_on_edit_maps_to_display_name_and_bare_409_stays_desk', () => {
    const form = userToForm(users[2]!)
    expect(userSaveErrors(409, form, ctx(), 'name_taken')).toEqual({ displayName: 'To imię jest już zajęte.' })
    expect(userSaveErrors(409, form, ctx(), null)).toEqual({ desk: 'Biurko zostało właśnie zajęte. Odśwież listę.' })
  })

  it('save_409_name_taken_on_create_maps_to_display_name', () => {
    const form = userToForm(users[2]!)
    expect(userSaveErrors(409, { ...form, desk: 2 }, ctx({ mode: 'create', editingId: null }), 'name_taken')).toEqual({
      displayName: 'To imię jest już zajęte.',
    })
  })

  it('save_other_statuses_map_to_a_form_error', () => {
    const form = userToForm(users[2]!)
    expect(userSaveErrors(400, form, ctx())).toEqual({ form: 'Serwer odrzucił dane. Sprawdź pola.' })
    expect(userSaveErrors(404, form, ctx())).toEqual({ form: 'Użytkownik nie istnieje. Odśwież listę.' })
    expect(userSaveErrors(500, form, ctx())).toEqual({ form: 'Nie udało się zapisać (HTTP 500).' })
    expect(userSaveErrors(0, form, ctx())).toEqual({ form: 'Serwer niedostępny, spróbuj ponownie.' })
  })

  it('reset_password_length', () => {
    expect(validateResetPassword('123456789')).toBe('Hasło musi mieć od 10 do 256 znaków.')
    expect(validateResetPassword('p'.repeat(257))).toBe('Hasło musi mieć od 10 do 256 znaków.')
    expect(validateResetPassword('0123456789')).toBeNull()
  })

  it('usersWithoutDesk_returns_active_users_without_desk_only', () => {
    const list = [
      adminUser(5),
      adminUser(2, { desk: 1 }),
      adminUser(4, { isActive: false }),
      adminUser(3, { isPluginAccount: true }),
    ]
    expect(usersWithoutDesk(list).map(u => u.id)).toEqual([3, 5])
    expect(usersWithoutDesk([])).toEqual([])
  })

  it('revokeKeyConfirmText_for_plugin_key_says_block_the_account', () => {
    const key = (isPluginAccount: boolean): AdminKey => ({
      id: 1, name: 'laptop', prefix: 'abcdefgh', createdAt: '2026-01-01T00:00:00Z', lastUsedAt: null, revokedAt: null,
      userId: 7, userDisplayName: 'Anna', isPluginAccount,
    })
    const plugin = revokeKeyConfirmText(key(true))
    expect(plugin).toContain('„laptop”')
    expect(plugin).toContain('Anna')
    expect(plugin).toContain('wymusi ponowną rejestrację')
    expect(plugin).toContain('zablokuj konto')
    expect(revokeKeyConfirmText(key(false))).toBe('Unieważnić klucz „laptop” użytkownika Anna?')
  })
})
