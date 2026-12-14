<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { createUser, getSettings, listAllKeys, listUsers, resetPassword, revokeAnyKey, setUserCharacter, updateUser } from '../api/admin'
import type { AdminKey, AdminUser } from '../api/types'
import {
  deskOptions,
  emptyUserForm,
  revokeKeyConfirmText,
  userSaveErrors,
  usersWithoutDesk,
  userToForm,
  validateResetPassword,
  validateUserForm,
  type UserForm,
  type UserFormContext,
  type UserFormErrors,
} from '../admin/adminLogic'
import { errorCode, errorMessage, errorStatus } from '../errors'
import { formatDateTime, keyStatus } from '../keys'
import { CHARACTER_LABELS, CHARACTERS } from '../scene/assets'
import { defaultModelFor } from '../scene/characterPlan'
import { useAuthStore } from '../stores/auth'

const auth = useAuthStore()
const deskCount = ref(0)
/** Zero desks is a valid setting, so loading is tracked apart from the count. */
const settingsLoaded = ref(false)

const users = ref<AdminUser[]>([])
const keys = ref<AdminKey[]>([])
const loadError = ref('')
/** Kept separately so the reload after a revoke does not hide its failure. */
const revokeError = ref('')

async function load() {
  loadError.value = ''
  try {
    const [u, k, settings] = await Promise.all([listUsers(), listAllKeys(), getSettings()])
    users.value = u
    keys.value = k
    deskCount.value = settings.deskCount
    settingsLoaded.value = true
  } catch (e) {
    loadError.value = errorMessage(e, 'Nie udało się wczytać danych')
  }
}

onMounted(load)

// ---- add / edit user ----
const editor = ref<{ mode: 'create' | 'edit'; id: number | null; form: UserForm } | null>(null)
/** Character in the edit form ('' = default); saved separately, only when changed. */
const editorCharacter = ref('')
const errors = ref<UserFormErrors>({})
const saving = ref(false)

const context = computed<UserFormContext>(() => ({
  mode: editor.value?.mode ?? 'create',
  deskCount: deskCount.value,
  users: users.value,
  editingId: editor.value?.id ?? null,
  selfId: auth.me?.id ?? null,
}))
const desks = computed(() => deskOptions(deskCount.value, users.value, editor.value?.id ?? null))
const isSelf = computed(() => editor.value?.id != null && editor.value.id === auth.me?.id)
/** Plugin accounts have no password and can never be admins. */
const editingPluginAccount = computed(() => users.value.find(u => u.id === editor.value?.id)?.isPluginAccount ?? false)
const deskless = computed(() => usersWithoutDesk(users.value))

function startCreate() {
  editor.value = { mode: 'create', id: null, form: emptyUserForm() }
  errors.value = {}
}

function startEdit(u: AdminUser) {
  editor.value = { mode: 'edit', id: u.id, form: userToForm(u) }
  editorCharacter.value = u.character ?? ''
  errors.value = {}
}

async function save() {
  const e = editor.value
  if (!e) return
  errors.value = validateUserForm(e.form, context.value)
  if (Object.keys(errors.value).length > 0) return
  const f = e.form
  saving.value = true
  try {
    if (e.mode === 'create') {
      await createUser({ login: f.login.trim(), displayName: f.displayName.trim(), password: f.password, color: f.color, desk: f.desk, isAdmin: f.isAdmin })
    } else {
      await updateUser(e.id!, { displayName: f.displayName.trim(), color: f.color, desk: f.desk, isAdmin: f.isAdmin, isActive: f.isActive })
      const before = users.value.find(u => u.id === e.id)?.character ?? ''
      if (editorCharacter.value !== before) await setUserCharacter(e.id!, editorCharacter.value || null)
    }
    const savedSelf = e.id !== null && e.id === auth.me?.id
    editor.value = null
    await load()
    if (savedSelf) await auth.fetchMe().catch(() => {})
  } catch (err) {
    errors.value = userSaveErrors(errorStatus(err), f, context.value, errorCode(err))
  } finally {
    saving.value = false
  }
}

// ---- reset password ----
const reset = ref<{ user: AdminUser; password: string; error: string; done: boolean } | null>(null)

async function submitReset() {
  const r = reset.value
  if (!r) return
  r.done = false
  r.error = validateResetPassword(r.password) ?? ''
  if (r.error) return
  try {
    await resetPassword(r.user.id, r.password)
    r.password = ''
    r.done = true
  } catch (err) {
    r.error = errorStatus(err) === 404 ? 'Użytkownik nie istnieje.' : errorMessage(err, 'Nie udało się zresetować hasła')
  }
}

// ---- keys ----
async function revoke(k: AdminKey) {
  if (!confirm(revokeKeyConfirmText(k))) return
  revokeError.value = ''
  try {
    await revokeAnyKey(k.id)
  } catch (e) {
    revokeError.value = errorMessage(e, 'Nie udało się unieważnić klucza')
  }
  await load()
}
</script>

<template>
  <main class="page">
    <h1>Administracja</h1>
    <p v-if="loadError" class="error" role="alert">{{ loadError }}</p>
    <p v-if="revokeError" class="error" role="alert">{{ revokeError }}</p>

    <section>
      <h2>Użytkownicy</h2>
      <table>
        <thead>
          <tr>
            <th>Login</th>
            <th>Imię</th>
            <th>Biurko</th>
            <th>Admin</th>
            <th>Aktywny</th>
            <th>Klucze</th>
            <th />
          </tr>
        </thead>
        <tbody>
          <tr v-for="u in users" :key="u.id">
            <td>{{ u.login }}</td>
            <td>
              <span class="swatch" :style="{ background: u.color }" /> {{ u.displayName }}
              <span v-if="u.isPluginAccount" class="badge">z pluginu</span>
            </td>
            <td>
              <template v-if="u.desk !== null">{{ u.desk }}</template>
              <span v-else class="warning">brak – nie pojawi się w biurze</span>
            </td>
            <td><span v-if="u.isAdmin" class="badge">admin</span><span v-else class="muted">—</span></td>
            <td><span :class="['badge', u.isActive ? 'ok' : 'muted-badge']">{{ u.isActive ? 'tak' : 'nie' }}</span></td>
            <td>{{ u.keyCount }}</td>
            <td class="buttons">
              <button type="button" @click="startEdit(u)">Edytuj</button>
              <button v-if="!u.isPluginAccount" type="button" @click="reset = { user: u, password: '', error: '', done: false }">
                Resetuj hasło
              </button>
            </td>
          </tr>
        </tbody>
      </table>
      <p><button type="button" class="primary" @click="startCreate">Dodaj użytkownika</button></p>

      <form v-if="editor" class="stack panel" novalidate @submit.prevent="save">
        <h3>{{ editor.mode === 'create' ? 'Nowy użytkownik' : `Edycja: ${editor.form.login}` }}</h3>
        <label v-if="editor.mode === 'create'">
          Login
          <input v-model="editor.form.login" maxlength="64" autocomplete="off" />
          <span v-if="errors.login" class="field-error">{{ errors.login }}</span>
        </label>
        <label v-if="editor.mode === 'create'">
          Hasło startowe
          <input v-model="editor.form.password" type="password" autocomplete="new-password" />
          <span v-if="errors.password" class="field-error">{{ errors.password }}</span>
        </label>
        <label>
          Imię
          <input v-model="editor.form.displayName" maxlength="100" />
          <span v-if="errors.displayName" class="field-error">{{ errors.displayName }}</span>
        </label>
        <label>
          Kolor
          <input v-model="editor.form.color" type="color" />
          <span v-if="errors.color" class="field-error">{{ errors.color }}</span>
        </label>
        <label>
          Biurko
          <select v-model="editor.form.desk" :disabled="!settingsLoaded">
            <option v-for="d in desks" :key="d.value ?? 'none'" :value="d.value" :disabled="d.occupiedBy !== null">
              {{ d.label }}
            </option>
          </select>
          <span v-if="!settingsLoaded" class="muted">Wczytywanie liczby biurek…</span>
          <span v-else-if="editor.form.desk === null" class="warning">Bez biurka użytkownik nie pojawi się w biurze.</span>
          <span v-if="errors.desk" class="field-error">{{ errors.desk }}</span>
        </label>
        <label v-if="editor.mode === 'edit'">
          Postać
          <select v-model="editorCharacter">
            <option value="">Domyślna ({{ CHARACTER_LABELS[defaultModelFor(editor.id!)] }})</option>
            <option v-for="c in CHARACTERS" :key="c" :value="c">{{ CHARACTER_LABELS[c] }}</option>
            <option
              v-if="editorCharacter && !(CHARACTERS as readonly string[]).includes(editorCharacter)"
              :value="editorCharacter"
            >
              {{ editorCharacter }} (nieznana)
            </option>
          </select>
        </label>
        <label v-if="!editingPluginAccount" class="inline">
          <input v-model="editor.form.isAdmin" type="checkbox" :disabled="isSelf" /> Administrator
        </label>
        <span v-if="errors.isAdmin" class="field-error">{{ errors.isAdmin }}</span>
        <label v-if="editor.mode === 'edit'" class="inline">
          <input v-model="editor.form.isActive" type="checkbox" :disabled="isSelf" /> Aktywny
        </label>
        <span v-if="errors.isActive" class="field-error">{{ errors.isActive }}</span>
        <p v-if="editor.mode === 'edit' && !editor.form.isActive" class="warning">
          Dezaktywacja unieważni wszystkie klucze użytkownika i usunie go z biura.
        </p>
        <p v-if="errors.form" class="error" role="alert">{{ errors.form }}</p>
        <div class="buttons">
          <button type="submit" :disabled="saving || !settingsLoaded">Zapisz</button>
          <button type="button" @click="editor = null">Anuluj</button>
        </div>
      </form>

      <form v-if="reset" class="stack panel" novalidate @submit.prevent="submitReset">
        <h3>Reset hasła: {{ reset.user.login }}</h3>
        <label>
          Nowe hasło
          <input v-model="reset.password" type="password" autocomplete="new-password" />
          <span v-if="reset.error" class="field-error">{{ reset.error }}</span>
        </label>
        <p v-if="reset.done" class="muted" aria-live="polite">Hasło zostało zmienione.</p>
        <div class="buttons">
          <button type="submit">Ustaw hasło</button>
          <button type="button" @click="reset = null">Zamknij</button>
        </div>
      </form>
    </section>

    <section>
      <h2>Bez biurka</h2>
      <ul v-if="deskless.length > 0">
        <li v-for="u in deskless" :key="u.id">
          {{ u.displayName }} <span class="muted">({{ u.login }})</span>
          <span v-if="u.isPluginAccount" class="badge">z pluginu</span>
        </li>
      </ul>
      <p v-else class="muted">Wszyscy mają biurka.</p>
    </section>

    <section>
      <h2>Wszystkie klucze API</h2>
      <p class="muted">Unieważnienie klucza z pluginu tylko wymusza ponowną rejestrację. Żeby odciąć osobę, zablokuj jej konto.</p>
      <table v-if="keys.length > 0">
        <thead>
          <tr>
            <th>Użytkownik</th>
            <th>Nazwa</th>
            <th>Prefiks</th>
            <th>Utworzony</th>
            <th>Ostatnio użyty</th>
            <th>Status</th>
            <th />
          </tr>
        </thead>
        <tbody>
          <tr v-for="k in keys" :key="k.id">
            <td>{{ k.userDisplayName }}</td>
            <td>{{ k.name }}</td>
            <td><code>{{ k.prefix }}</code></td>
            <td>{{ formatDateTime(k.createdAt) }}</td>
            <td>{{ formatDateTime(k.lastUsedAt) }}</td>
            <td><span :class="['badge', k.revokedAt === null ? 'ok' : 'muted-badge']">{{ keyStatus(k) }}</span></td>
            <td>
              <button v-if="k.revokedAt === null" type="button" @click="revoke(k)">Unieważnij</button>
            </td>
          </tr>
        </tbody>
      </table>
      <p v-else class="muted">Brak kluczy.</p>
    </section>
  </main>
</template>

<style scoped>
.swatch {
  display: inline-block;
  box-shadow: 0 0 0 1px var(--line);
  width: 0.8rem;
  height: 0.8rem;
  border-radius: 50%;
  vertical-align: middle;
}
.buttons {
  display: flex;
  gap: 0.5rem;
}
.panel {
  margin: 1rem 0;
  padding: 1.25rem;
  max-width: 30rem;
  background: var(--surface-inner);
  border: 1px solid var(--line);
  border-radius: var(--radius);
}
.panel h3 {
  margin: 0;
}
.stack label.inline {
  display: flex;
  gap: 0.4rem;
  align-items: center;
}
</style>
