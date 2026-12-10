<script setup lang="ts">
import { useRouter } from 'vue-router'
import { useAuthStore } from '../stores/auth'

const auth = useAuthStore()
const router = useRouter()

async function logout() {
  try {
    await auth.logout()
  } catch {
    // The session is cleared client-side anyway; the server cookie simply expires on its own.
  }
  await router.replace('/login')
}
</script>

<template>
  <nav class="topbar">
    <RouterLink to="/">Biuro</RouterLink>
    <RouterLink to="/profile">Mój profil</RouterLink>
    <RouterLink v-if="auth.me?.isAdmin" to="/admin">Admin</RouterLink>
    <span class="spacer" />
    <span>{{ auth.me?.displayName }}</span>
    <button type="button" @click="logout">Wyloguj</button>
  </nav>
</template>

<style scoped>
.topbar {
  display: flex;
  gap: 1rem;
  align-items: center;
  padding: 0.6rem 1.5rem;
  background: #2b2b2b;
  color: #f6f5f2;
}
a {
  color: #d8d4ca;
  text-decoration: none;
}
a.router-link-exact-active {
  color: #fff;
  font-weight: 600;
}
.spacer {
  flex: 1;
}
</style>
