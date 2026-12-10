<script setup lang="ts">
import { ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { HttpError } from '../api/http'
import { serverUnavailableMessage } from '../routerGuard'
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
      <h1>Biuro agentów</h1>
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
}
form {
  display: grid;
  gap: 0.75rem;
  width: 18rem;
  padding: 2rem;
  background: #fff;
  border-radius: 8px;
  box-shadow: 0 2px 12px rgb(0 0 0 / 8%);
}
h1 {
  margin: 0 0 0.5rem;
  font-size: 1.4rem;
}
label {
  display: grid;
  gap: 0.25rem;
}
.error {
  margin: 0;
  color: #b3261e;
}
</style>
