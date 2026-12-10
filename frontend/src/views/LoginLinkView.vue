<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { errorStatus } from '../errors'
import { linkExpiredMessage, linkLoginErrorMessage, takeLinkToken } from '../loginLink'
import { useAuthStore } from '../stores/auth'

const auth = useAuthStore()
const router = useRouter()

const expired = ref(false)
const error = ref('')

onMounted(async () => {
  const token = takeLinkToken(location.hash)
  // The token must not stay in the address bar or the history (the router's own state is kept).
  history.replaceState(history.state, '', '/login/link')
  if (token === null) {
    expired.value = true
    return
  }
  try {
    await auth.loginWithLink(token)
    await router.replace('/')
  } catch (e) {
    const status = errorStatus(e)
    if (status === 401) expired.value = true
    else error.value = linkLoginErrorMessage(status)
  }
})
</script>

<template>
  <main class="login">
    <div class="card">
      <h1>Biuro agentów</h1>
      <template v-if="expired">
        <p class="error" role="alert">{{ linkExpiredMessage }}</p>
        <p><RouterLink to="/login">Zaloguj się hasłem</RouterLink></p>
      </template>
      <p v-else-if="error" class="error" role="alert">{{ error }}</p>
      <p v-else class="muted" aria-live="polite">Logowanie…</p>
    </div>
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
.card {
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
h1 {
  margin: 0;
  font-size: 1.5rem;
}
p {
  margin: 0;
}
</style>
