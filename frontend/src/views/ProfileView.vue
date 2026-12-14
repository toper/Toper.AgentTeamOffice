<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { changePassword, listMyKeys, revokeMyKey, setMyCharacter } from '../api/profile'
import type { ApiKeyView } from '../api/types'
import CharacterPicker from '../components/CharacterPicker.vue'
import NewKeyModal from '../components/NewKeyModal.vue'
import { errorMessage, errorStatus } from '../errors'
import { formatDateTime, keyStatus } from '../keys'
import { passwordChangeErrors, validatePasswordChange, type PasswordChangeErrors } from '../profile/profileLogic'
import { defaultModelFor } from '../scene/characterPlan'
import { useAuthStore } from '../stores/auth'

const auth = useAuthStore()

const keys = ref<ApiKeyView[]>([])
const keysError = ref('')
/** Kept separately so the list reload after a revoke does not hide its failure. */
const revokeError = ref('')
const showNewKey = ref(false)

async function loadKeys() {
  keysError.value = ''
  try {
    keys.value = await listMyKeys()
  } catch (e) {
    keysError.value = errorMessage(e, 'Nie udało się wczytać kluczy')
  }
}

async function revoke(k: ApiKeyView) {
  if (!confirm(`Unieważnić klucz „${k.name}”? Hooki używające go przestaną działać.`)) return
  revokeError.value = ''
  try {
    await revokeMyKey(k.id)
  } catch (e) {
    revokeError.value = errorMessage(e, 'Nie udało się unieważnić klucza')
  }
  await loadKeys()
}

const password = reactive({ current: '', next: '', repeat: '' })
const passwordErrors = ref<PasswordChangeErrors>({})
const passwordDone = ref(false)
const passwordBusy = ref(false)

async function submitPassword() {
  passwordDone.value = false
  passwordErrors.value = validatePasswordChange(password)
  if (Object.keys(passwordErrors.value).length > 0) return
  passwordBusy.value = true
  try {
    await changePassword(password.current, password.next)
    Object.assign(password, { current: '', next: '', repeat: '' })
    passwordDone.value = true
  } catch (e) {
    passwordErrors.value = passwordChangeErrors(errorStatus(e))
  } finally {
    passwordBusy.value = false
  }
}

const characterBusy = ref(false)
const characterError = ref('')
const characterSaved = ref(false)

async function chooseCharacter(id: string | null) {
  if (!auth.me || characterBusy.value) return
  characterBusy.value = true
  characterError.value = ''
  characterSaved.value = false
  try {
    await setMyCharacter(id)
    auth.me.character = id
    characterSaved.value = true
  } catch (e) {
    characterError.value = errorMessage(e, 'Nie udało się zapisać postaci')
  } finally {
    characterBusy.value = false
  }
}

onMounted(loadKeys)
</script>

<template>
  <main class="page">
    <h1>Mój profil</h1>
    <p class="muted">
      {{ auth.me?.displayName }} ({{ auth.me?.login }}) ·
      {{ auth.me?.desk ? `biurko ${auth.me.desk}` : 'bez biurka – nie pojawisz się w biurze' }}
    </p>

    <section v-if="auth.me">
      <h2>Postać w biurze</h2>
      <p class="muted">Wybierz, jak wyglądasz przy biurku. Zmianę od razu widać u wszystkich oglądających biuro.</p>
      <CharacterPicker
        :model-value="auth.me.character"
        :default-id="defaultModelFor(auth.me.id)"
        :disabled="characterBusy"
        @choose="chooseCharacter"
      />
      <p v-if="characterError" class="error" role="alert">{{ characterError }}</p>
      <p v-else-if="characterSaved" class="muted" aria-live="polite">Zapisano.</p>
    </section>

    <section>
      <h2>Klucze API</h2>
      <p class="muted">Klucz pozwala hookom Claude Code na Twoim komputerze wysyłać zdarzenia do biura.</p>
      <p v-if="auth.me?.isPluginAccount">Konto z pluginu biuro: klucze wydaje plugin, tu możesz je unieważnić.</p>
      <p v-if="keysError" class="error" role="alert">{{ keysError }}</p>
      <p v-if="revokeError" class="error" role="alert">{{ revokeError }}</p>
      <table v-if="keys.length > 0">
        <thead>
          <tr>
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
      <p v-else class="muted">Nie masz jeszcze żadnego klucza.</p>
      <p v-if="!auth.me?.isPluginAccount"><button type="button" class="primary" @click="showNewKey = true">Nowy klucz</button></p>
    </section>

    <section v-if="!auth.me?.isPluginAccount">
      <h2>Zmiana hasła</h2>
      <form class="stack" novalidate @submit.prevent="submitPassword">
        <label>
          Obecne hasło
          <input v-model="password.current" type="password" autocomplete="current-password" />
          <span v-if="passwordErrors.current" class="field-error">{{ passwordErrors.current }}</span>
        </label>
        <label>
          Nowe hasło
          <input v-model="password.next" type="password" autocomplete="new-password" />
          <span v-if="passwordErrors.next" class="field-error">{{ passwordErrors.next }}</span>
        </label>
        <label>
          Powtórz nowe hasło
          <input v-model="password.repeat" type="password" autocomplete="new-password" />
          <span v-if="passwordErrors.repeat" class="field-error">{{ passwordErrors.repeat }}</span>
        </label>
        <p v-if="passwordErrors.form" class="error" role="alert">{{ passwordErrors.form }}</p>
        <p v-if="passwordDone" class="muted" aria-live="polite">Hasło zostało zmienione.</p>
        <div><button type="submit" :disabled="passwordBusy">Zmień hasło</button></div>
      </form>
    </section>

    <NewKeyModal v-if="showNewKey && !auth.me?.isPluginAccount" @created="loadKeys" @close="showNewKey = false" />
  </main>
</template>
