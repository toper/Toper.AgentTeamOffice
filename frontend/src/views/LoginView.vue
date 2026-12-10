<script setup lang="ts">
import { ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { HttpError } from '../api/http'
import { serverUnavailableMessage } from '../errors'
import { safeRedirect } from '../safeRedirect'
import { useAuthStore } from '../stores/auth'

const auth = useAuthStore()
const route = useRoute()
const router = useRouter()

const login = ref('')
const password = ref('')
const error = ref(route.query.error === 'unavailable' ? serverUnavailableMessage : '')
const busy = ref(false)

async function submit() {
  error.value = ''
  busy.value = true
  try {
    await auth.login(login.value, password.value)
    await router.replace(safeRedirect(route.query.redirect))
  } catch (e) {
    if (e instanceof HttpError && e.status === 401) error.value = 'Nieprawidłowy login lub hasło.'
    else if (e instanceof HttpError && e.status === 429) error.value = 'Za dużo prób logowania. Spróbuj ponownie za chwilę.'
    else error.value = 'Nie udało się zalogować. Spróbuj ponownie.'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <main class="login">
    <form @submit.prevent="submit">
      <div class="head">
        <h1>Biuro agentów</h1>
        <p class="muted">Zaloguj się, aby zobaczyć, nad czym pracuje zespół.</p>
      </div>
      <label>
        Login
        <input v-model="login" autocomplete="username" required autofocus />
      </label>
      <label>
        Hasło
        <input v-model="password" type="password" autocomplete="current-password" required />
      </label>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
      <button type="submit" :disabled="busy">Zaloguj</button>
    </form>
  </main>
</template>

<style scoped>
.login {
  display: grid;
  place-items: center;
  min-height: 100vh;
  padding: 1.5rem;
  box-sizing: border-box;
}
form {
  display: grid;
  gap: 1rem;
  width: min(22rem, 100%);
  padding: 2rem;
  box-sizing: border-box;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  box-shadow: var(--shadow-raised);
}
.head h1 {
  margin: 0;
  font-size: 1.5rem;
}
.head p {
  margin: 0.25rem 0 0;
  font-size: 0.9rem;
}
label {
  display: grid;
  gap: 0.3rem;
  font-size: 0.9rem;
  font-weight: 600;
  color: var(--text-2);
}
input {
  font-weight: 400;
}
button {
  min-height: 40px;
  margin-top: 0.25rem;
}
.error {
  margin: 0;
}
</style>
