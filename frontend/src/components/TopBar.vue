<script setup lang="ts">
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '../stores/auth'
import { useOfficeStore } from '../stores/office'

const auth = useAuthStore()
const office = useOfficeStore()
const route = useRoute()
const router = useRouter()

/** The office counts and connection are live only while the office view is open. */
const connectionLabels = { connecting: 'łączenie…', online: 'na żywo', offline: 'brak połączenia' }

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
    <template v-if="route.path === '/'">
      <span class="counts">
        aktywne osoby: {{ office.counts.people }} · sesje: {{ office.counts.sessions }} · subagenci:
        {{ office.counts.subagents }}
      </span>
      <span :class="['connection', office.connection]" role="status">
        <span class="dot" aria-hidden="true"></span>{{ connectionLabels[office.connection] }}
      </span>
    </template>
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
.counts {
  color: #d8d4ca;
  font-size: 0.9rem;
}
.connection {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  font-size: 0.9rem;
}
.dot {
  width: 0.6rem;
  height: 0.6rem;
  border-radius: 50%;
  background: #e0a526;
}
.connection.online .dot {
  background: #3ccf63;
}
.connection.offline .dot {
  background: #e5484d;
}
</style>
