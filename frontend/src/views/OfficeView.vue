<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, toRaw, watch } from 'vue'
import { useRouter } from 'vue-router'
import { connectOffice, type OfficeConnection } from '../api/officeHub'
import type { ActorState, SessionView, UserView } from '../api/types'
import ChatPanel from '../components/ChatPanel.vue'
import { buildDeskModel } from '../office/deskModel'
import { computeLayout } from '../scene/layout'
import { retryWithBackoff } from '../scene/retry'
import type { OfficeScene } from '../scene/OfficeScene'
import { redirectToLoginIfLoggedOut } from '../sessionLost'
import { useAuthStore } from '../stores/auth'
import { useChatStore } from '../stores/chat'
import { useOfficeStore } from '../stores/office'
import { theme } from '../theme'

// The 3D scene shows the office; a visually hidden text list keeps the state readable for screen
// readers (and becomes visible when WebGL is unavailable).
const office = useOfficeStore()
const auth = useAuthStore()
const chat = useChatStore()
const router = useRouter()

const stateLabels: Record<ActorState, string> = {
  computer: 'przy komputerze',
  library: 'w bibliotece',
  thinking: 'myśli',
  waiting: 'czeka na decyzję',
  idle: 'bezczynny',
}

// Users without a desk do not appear in the office.
const desks = computed(() =>
  [...office.users.values()]
    .filter(u => u.desk !== null)
    .sort((a, b) => a.desk! - b.desk!)
    .map(user => ({ user, model: buildDeskModel(user.id, office.sessions.values(), office.subagents.values()) })),
)

const appVersion = __APP_VERSION__

const task = (s: SessionView) => [s.folder, s.branch].filter(Boolean).join(' · ') || s.sessionId

const sceneHost = ref<HTMLElement>()
/** Set while the scene cannot be shown: the text list becomes visible with this message. */
const sceneError = ref<string | null>(null)
let scene: OfficeScene | undefined
let mounted = false
const stopRetries = new AbortController()
/** Model loading is retried after 5 s, 15 s, then every 60 s. */
const MODEL_RETRY_DELAYS = [5_000, 15_000, 60_000]
let stopWatchers: (() => void)[] = []

const deskOwners = computed(() => {
  const owners = new Map<number, UserView>()
  for (const u of office.users.values()) if (u.desk !== null) owners.set(u.desk, u)
  return owners
})

/** Plain copies of the live sessions and subagents for the scene's characters. */
const live = computed(() => ({
  sessions: [...office.sessions.values()].map(s => toRaw(s)),
  subagents: [...office.subagents.values()].map(a => toRaw(a)),
}))

function syncOwners() {
  scene?.setDeskOwners(deskOwners.value)
}

async function startScene() {
  try {
    // Loaded lazily: three.js stays out of the login bundle and out of unit tests.
    const { OfficeScene } = await import('../scene/OfficeScene')
    if (!mounted || !sceneHost.value) return
    scene = new OfficeScene(sceneHost.value)
  } catch (error) {
    console.error('Nie udało się uruchomić sceny 3D.', error)
    sceneError.value = 'Nie udało się uruchomić widoku 3D – poniżej stan biura w formie listy.'
    return
  }
  const sceneRef = scene
  stopWatchers = [
    watch(theme, t => scene?.setTheme(t), { immediate: true }),

    watch(
      () => office.deskCount,
      n => {
        scene?.setLayout(computeLayout(n))
        syncOwners()
      },
      { immediate: true },
    ),
    watch(deskOwners, syncOwners),
    // Only real data reaches the scene: its first sync with it places everyone without a procession.
    watch(
      [live, () => office.loaded],
      ([input, loaded]) => {
        if (loaded) scene?.setOffice(input)
      },
      { immediate: true },
    ),
  ]
  const loaded = await retryWithBackoff(() => sceneRef.loadModels(), MODEL_RETRY_DELAYS, stopRetries.signal, (_, error) => {
    console.error('Nie udało się wczytać modeli 3D biura.', error)
    sceneError.value = 'Nie udało się wczytać modeli biura — widok uproszczony.'
  })
  if (loaded) sceneError.value = null
}

let connection: OfficeConnection | undefined
function sendChat(text: string, nick: string | null) {
  return connection ? connection.sendChat(text, nick) : Promise.reject(new Error('offline'))
}

onMounted(() => {
  mounted = true
  connection = connectOffice(office, () => redirectToLoginIfLoggedOut(auth, router), chat)
  void startScene()
})
onUnmounted(() => {
  mounted = false
  stopRetries.abort()
  void connection?.stop()
  for (const stop of stopWatchers) stop()
  scene?.dispose()
  scene = undefined
})
</script>

<template>
  <main class="office">
    <!-- Counts and the connection status are in the top bar. -->
    <h1 class="visually-hidden">Biuro</h1>

    <div class="body">
      <div class="stage">
        <div v-show="!sceneError" ref="sceneHost" class="scene" aria-hidden="true"></div>
        <p v-if="sceneError" class="error" role="status">{{ sceneError }}</p>

        <section :class="{ 'visually-hidden': !sceneError }" aria-label="Stan biura">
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
        </section>
      </div>

      <ChatPanel :guest="auth.me?.isViewer ?? false" :online="office.connection === 'online'" :send="sendChat" />
    </div>

    <footer>
      Modele 3D: <a href="https://kenney.nl" target="_blank" rel="noopener noreferrer">Kenney</a> (CC0)
      <span class="version tabular">· wersja {{ appVersion }}</span>
    </footer>
  </main>
</template>

<style scoped>
.office {
  padding: 1rem 1.5rem;
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  flex: 1;
  min-height: 0;
  box-sizing: border-box;
}
.body {
  display: flex;
  gap: 0.75rem;
  flex: 1;
  min-height: 0;
}
.stage {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  flex: 1;
  min-width: 0;
  min-height: 0;
}
@media (max-width: 900px) {
  .body {
    flex-direction: column;
  }
}
.scene {
  position: relative;
  flex: 1;
  min-height: 20rem;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  box-shadow: var(--shadow-soft);
  overflow: hidden;
}
.scene :deep(.desk-plate) {
  padding: 0.1rem 0.55rem;
  border-radius: 999px;
  color: #fff;
  font-size: 0.8rem;
  font-weight: 600;
  white-space: nowrap;
  box-shadow: 0 1px 3px rgb(0 0 0 / 0.2);
}
.scene :deep(.task-plate),
.scene :deep(.helper-plate) {
  pointer-events: auto;
  max-width: 13rem;
  padding: 0.1rem 0.45rem;
  border-radius: 6px;
  background: color-mix(in srgb, var(--surface) 92%, transparent);
  color: var(--text);
  font-size: 0.66rem;
  line-height: 1.25;
  text-align: center;
  box-shadow: 0 1px 3px rgb(0 0 0 / 0.25);
}
.scene :deep(.helper-plate) {
  max-width: 11rem;
  padding: 0.1rem 0.4rem;
  font-size: 0.6rem;
}
/* Task plate hangs just below the desk's name plate (zero-size anchor at the same point). */
.scene :deep(.task-anchor) {
  position: relative;
  width: 0;
  height: 0;
}
.scene :deep(.task-anchor > .task-plate) {
  position: absolute;
  left: 0;
  top: 0.75rem;
  transform: translateX(-50%);
  width: max-content;
}
/* Zoomed out: only the essentials, so plates do not cover each other. */
.scene :deep(.far .line2),
.scene :deep(.far .character-label.subagent),
.scene :deep(.compact .character-label.subagent) {
  display: none;
}
.scene :deep(.line1) {
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.scene :deep(.line2) {
  color: var(--text-2);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.scene :deep(.character-label) {
  padding: 0 0.35rem;
  border-radius: 4px;
  background: rgb(43 43 43 / 0.72);
  color: #fff;
  font-size: 0.68rem;
  white-space: nowrap;
}
.scene :deep(.character-label.subagent) {
  font-size: 0.58rem;
}
.scene :deep(.bubble) {
  min-width: 1.4rem;
  padding: 0 0.3rem;
  border-radius: 999px;
  background: var(--surface);
  color: var(--text);
  font-size: 0.9rem;
  font-weight: 700;
  line-height: 1.3;
  text-align: center;
  box-shadow: 0 1px 3px rgb(0 0 0 / 0.3);
}
.scene :deep(.bubble.alert) {
  background: #f28c18;
  color: #fff;
}
.scene :deep(.overflow-badge) {
  padding: 0.05rem 0.45rem;
  border-radius: 999px;
  background: #2b2b2b;
  color: #fff;
  font-size: 0.75rem;
  font-weight: 700;
}
.visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
  border: 0;
}
footer {
  font-size: 0.8rem;
  color: var(--text-3);
}
.desks > li {
  margin: 0.75rem 0;
}
.title,
.empty {
  color: var(--text-3);
}
</style>
