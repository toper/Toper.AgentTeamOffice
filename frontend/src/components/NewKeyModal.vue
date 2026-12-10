<script setup lang="ts">
import { onUnmounted, ref, watch } from 'vue'
import { createKey, getHookConfig } from '../api/profile'
import type { HookConfig, HookOs } from '../api/types'
import { errorStatus, serverUnavailableMessage } from '../errors'
import { defaultHookOs, hookOsOptions, hookScriptPath, validateKeyName } from '../profile/profileLogic'

// The plaintext key (and the settings JSON that embeds it) lives only in this component's state:
// never in a store, storage, URL or log. It is wiped when the modal closes or unmounts, and
// responses arriving after that are dropped.
const emit = defineEmits<{ close: []; created: [] }>()

const name = ref('')
const nameError = ref('')
const busy = ref(false)
const key = ref('')
const os = ref<HookOs>(defaultHookOs(navigator.platform))
const config = ref<HookConfig | null>(null)
const configError = ref('')
const copied = ref('')
let alive = true

function wipe() {
  alive = false
  key.value = ''
  config.value = null
}
onUnmounted(wipe)

function close() {
  wipe()
  emit('close')
}

async function create() {
  nameError.value = validateKeyName(name.value) ?? ''
  if (nameError.value) return
  busy.value = true
  try {
    const created = await createKey(name.value.trim())
    if (!alive) return
    key.value = created.key
    emit('created')
    await loadConfig()
  } catch (e) {
    const status = errorStatus(e)
    nameError.value = status === 400 ? 'Nieprawidłowa nazwa klucza.' : status === 0 ? serverUnavailableMessage : 'Nie udało się utworzyć klucza.'
  } finally {
    busy.value = false
  }
}

async function loadConfig() {
  if (!alive || !key.value) return
  const requestedOs = os.value
  config.value = null
  configError.value = ''
  try {
    const answer = await getHookConfig(requestedOs, key.value)
    if (alive && os.value === requestedOs) config.value = answer // drop stale answers (closed modal / other OS)
  } catch (e) {
    if (!alive || os.value !== requestedOs) return
    const status = errorStatus(e)
    configError.value =
      status === 400
        ? 'Serwer nie przyjął klucza (mógł zostać unieważniony).'
        : status === 0
          ? serverUnavailableMessage
          : 'Nie udało się pobrać konfiguracji. Spróbuj ponownie.'
  }
}
watch(os, loadConfig)

async function copy(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text)
    copied.value = `Skopiowano ${what}.`
  } catch {
    copied.value = 'Nie udało się skopiować. Zaznacz tekst i skopiuj ręcznie.'
  }
}
</script>

<template>
  <div class="backdrop">
    <div class="modal" role="dialog" aria-modal="true" aria-labelledby="new-key-title">
      <h2 id="new-key-title">Nowy klucz API</h2>

      <form v-if="!key" class="stack" @submit.prevent="create">
        <label>
          Nazwa klucza (np. nazwa komputera)
          <input v-model="name" maxlength="100" autofocus />
          <span v-if="nameError" class="field-error">{{ nameError }}</span>
        </label>
        <div class="actions">
          <button type="submit" :disabled="busy">Utwórz</button>
          <button type="button" :disabled="busy" @click="close">Anuluj</button>
        </div>
      </form>

      <template v-else>
        <p class="warning"><strong>Skopiuj klucz teraz: nie zobaczysz go ponownie.</strong></p>
        <div class="row">
          <input class="mono" :value="key" readonly aria-label="Klucz API" @focus="($event.target as HTMLInputElement).select()" />
          <button type="button" @click="copy(key, 'klucz')">Kopiuj</button>
        </div>

        <h3>Konfiguracja hooków Claude Code</h3>
        <fieldset class="row">
          <legend>System</legend>
          <label v-for="o in hookOsOptions" :key="o.value">
            <input v-model="os" type="radio" name="hook-os" :value="o.value" /> {{ o.label }}
          </label>
        </fieldset>

        <p><a :href="hookScriptPath(os)" download>Pobierz skrypt hooka</a></p>

        <p v-if="configError" class="error" role="alert">{{ configError }}</p>
        <template v-if="config">
          <ol>
            <li v-for="(step, i) in config.instructions" :key="i">{{ step }}</li>
          </ol>
          <div class="row">
            <strong>Fragment settings.json</strong>
            <button type="button" @click="copy(config.settingsJson, 'konfigurację')">Kopiuj JSON</button>
          </div>
          <pre class="mono">{{ config.settingsJson }}</pre>
        </template>

        <p v-if="copied" class="muted" aria-live="polite">{{ copied }}</p>
        <div class="actions">
          <button type="button" @click="close">Zamknij</button>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.backdrop {
  position: fixed;
  inset: 0;
  background: var(--backdrop);
  display: grid;
  place-items: center;
  z-index: 10;
}
.modal {
  background: var(--surface);
  color: var(--text);
  padding: 1.5rem 1.75rem;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  box-shadow: var(--shadow-raised);
  width: min(48rem, 92vw);
  max-height: 90vh;
  overflow: auto;
}
.row {
  display: flex;
  gap: 0.6rem;
  align-items: center;
}
.row input.mono {
  flex: 1;
}
fieldset {
  border: none;
  padding: 0;
}
.mono {
  font-family: var(--font-mono);
}
h2 {
  margin-top: 0;
}
pre {
  background: var(--surface-2);
  border: 1px solid var(--line);
  border-radius: var(--radius-small);
  padding: 0.75rem;
  overflow: auto;
  font-size: 0.85rem;
}
.actions {
  display: flex;
  gap: 0.6rem;
  justify-content: flex-end;
}
</style>
