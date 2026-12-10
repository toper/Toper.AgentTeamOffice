<script setup lang="ts">
import { computed, onMounted, onUnmounted } from 'vue'
import { useRouter } from 'vue-router'
import { connectOffice, type OfficeConnection } from '../api/officeHub'
import type { ActorState, SessionView } from '../api/types'
import { buildDeskModel } from '../office/deskModel'
import { redirectToLoginIfLoggedOut } from '../sessionLost'
import { useAuthStore } from '../stores/auth'
import { useOfficeStore } from '../stores/office'

// Temporary text view of the office state (the 3D scene comes later).
const office = useOfficeStore()
const auth = useAuthStore()
const router = useRouter()

const stateLabels: Record<ActorState, string> = {
  computer: 'przy komputerze',
  library: 'w bibliotece',
  thinking: 'myśli',
  waiting: 'czeka na decyzję',
  idle: 'bezczynny',
}

const connectionLabels = { connecting: 'łączenie…', online: 'na żywo', offline: 'brak połączenia' }

// Users without a desk do not appear in the office.
const desks = computed(() =>
  [...office.users.values()]
    .filter(u => u.desk !== null)
    .sort((a, b) => a.desk! - b.desk!)
    .map(user => ({ user, model: buildDeskModel(user.id, office.sessions.values(), office.subagents.values()) })),
)

const task = (s: SessionView) => [s.folder, s.branch].filter(Boolean).join(' · ') || s.sessionId

let connection: OfficeConnection | undefined
onMounted(() => (connection = connectOffice(office, () => redirectToLoginIfLoggedOut(auth, router))))
onUnmounted(() => void connection?.stop())

async function logout() {
  void connection?.stop()
  try {
    await auth.logout()
  } catch {
    // The session is cleared client-side anyway; the server cookie simply expires on its own.
  }
  await router.replace('/login')
}
</script>

<template>
  <main class="office">
    <header>
      <h1>Biuro</h1>
      <span :class="['status', office.connection]">{{ connectionLabels[office.connection] }}</span>
      <span>
        Osoby: {{ office.counts.people }} · sesje: {{ office.counts.sessions }} · subagenci: {{ office.counts.subagents }}
      </span>
      <span class="spacer" />
      <span>{{ auth.me?.displayName }}</span>
      <button type="button" @click="logout">Wyloguj</button>
    </header>

    <p v-if="desks.length === 0">Nikt nie ma jeszcze przypisanego biurka.</p>
    <ul class="desks">
      <li v-for="{ user, model } in desks" :key="user.id">
        <strong :style="{ color: user.color }">Biurko {{ user.desk }} – {{ user.displayName }}</strong>
        <template v-if="model.main">
          <div>
            {{ task(model.main) }} — {{ stateLabels[model.main.state] }}
            <div v-if="model.main.title" class="title">{{ model.main.title }}</div>
          </div>
          <ul>
            <li v-for="h in model.helpers" :key="h.key">
              pomocnik: {{ task(h) }} — {{ stateLabels[h.state] }}<span v-if="h.title"> ({{ h.title }})</span>
            </li>
            <li v-for="a in model.subagents" :key="a.key">
              subagent {{ a.agentType ?? a.agentId }} — {{ stateLabels[a.state] }}
            </li>
            <li v-if="model.overflow > 0">+{{ model.overflow }}</li>
          </ul>
        </template>
        <div v-else class="empty">nieobecny</div>
      </li>
    </ul>
  </main>
</template>

<style scoped>
.office {
  padding: 1rem 1.5rem;
}
header {
  display: flex;
  gap: 1rem;
  align-items: center;
}
h1 {
  margin: 0;
  font-size: 1.3rem;
}
.spacer {
  flex: 1;
}
.status.online {
  color: #1e7b34;
}
.status.offline {
  color: #b3261e;
}
.desks > li {
  margin: 0.75rem 0;
}
.title,
.empty {
  color: #666;
}
</style>
