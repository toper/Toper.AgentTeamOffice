<script setup lang="ts">
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '../stores/auth'
import { useOfficeStore } from '../stores/office'
import { theme, toggleTheme } from '../theme'

const auth = useAuthStore()
const office = useOfficeStore()
const route = useRoute()
const router = useRouter()

/** The office counts and connection are live only while the office view is open. */
const connectionLabels = { connecting: 'łączenie…', online: 'na żywo', offline: 'brak połączenia' }

const themeLabel = computed(() => (theme.value === 'dark' ? 'Włącz motyw jasny' : 'Włącz motyw ciemny'))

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
  <header class="topbar">
    <RouterLink to="/" class="brand">Biuro agentów</RouterLink>
    <nav aria-label="Menu główne">
      <RouterLink to="/">Biuro</RouterLink>
      <RouterLink v-if="!auth.me?.isViewer" to="/profile">Mój profil</RouterLink>
      <RouterLink v-if="auth.me?.isAdmin" to="/admin">Admin</RouterLink>
    </nav>
    <span class="spacer" />
    <template v-if="route.path === '/'">
      <span class="counts tabular">
        aktywne osoby: <b>{{ office.counts.people }}</b> · sesje: <b>{{ office.counts.sessions }}</b> · subagenci:
        <b>{{ office.counts.subagents }}</b>
      </span>
      <span :class="['connection', office.connection]" role="status">
        <span class="dot" aria-hidden="true"></span>{{ connectionLabels[office.connection] }}
      </span>
    </template>
    <span class="user">{{ auth.me?.isViewer ? 'Podgląd' : auth.me?.displayName }}</span>
    <button type="button" class="icon" :aria-label="themeLabel" :title="themeLabel" @click="toggleTheme">
      <svg v-if="theme === 'dark'" viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="4.2" />
        <path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6" />
      </svg>
      <svg v-else viewBox="0 0 24 24" aria-hidden="true">
        <path d="M20 14.6A8.2 8.2 0 0 1 9.4 4a8.2 8.2 0 1 0 10.6 10.6Z" />
      </svg>
    </button>
    <button type="button" @click="logout">Wyloguj</button>
  </header>
</template>

<style scoped>
.topbar {
  position: sticky;
  top: 0;
  z-index: 5;
  display: flex;
  gap: 1.25rem;
  align-items: center;
  height: var(--header-height);
  padding: 0 1.5rem;
  box-sizing: border-box;
  background: var(--surface);
  border-bottom: 1px solid var(--line);
  box-shadow: var(--shadow-soft);
  color: var(--text);
}
.brand {
  font-size: 1.05rem;
  font-weight: 800;
  letter-spacing: -0.01em;
  color: var(--text);
  text-decoration: none;
}
nav {
  display: flex;
  gap: 0.25rem;
}
nav a {
  padding: 0.4rem 0.75rem;
  border-radius: var(--radius-small);
  color: var(--text-2);
  font-size: 0.92rem;
  font-weight: 600;
  text-decoration: none;
}
nav a:hover {
  background: var(--hover);
  color: var(--text);
}
nav a.router-link-exact-active {
  background: var(--nav-active-bg);
  color: var(--accent-text);
}
.spacer {
  flex: 1;
}
.counts {
  color: var(--text-3);
  font-size: 0.88rem;
}
.counts b {
  color: var(--text);
  font-weight: 700;
}
.connection {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.15rem 0.6rem;
  border: 1px solid var(--line);
  border-radius: 999px;
  color: var(--text-2);
  font-size: 0.82rem;
  font-weight: 600;
}
.dot {
  width: 0.55rem;
  height: 0.55rem;
  border-radius: 50%;
  background: var(--pending);
}
.connection.online .dot {
  background: var(--ok);
}
.connection.offline .dot {
  background: var(--error);
}
.user {
  font-size: 0.92rem;
  font-weight: 600;
}
button.icon {
  display: inline-grid;
  place-items: center;
  width: 36px;
  padding: 0;
}
button.icon svg {
  width: 18px;
  height: 18px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}
</style>
