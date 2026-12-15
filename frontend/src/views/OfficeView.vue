<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, toRaw, watch } from 'vue'
import { useRouter } from 'vue-router'
import { connectOffice, type OfficeConnection } from '../api/officeHub'
import type { UserView } from '../api/types'
import ChatPanel from '../components/ChatPanel.vue'
import { buildDeskModel } from '../office/deskModel'
import { LOOK_LABELS, lookOf } from '../office/look'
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

// Users without a desk do not appear in the office.
const desks = computed(() =>
  [...office.users.values()]
    .filter(u => u.desk !== null)
    .sort((a, b) => a.desk! - b.desk!)
    .map(user => ({ user, model: buildDeskModel(user.id, office.sessions.values(), office.subagents.values()) })),
)

const appVersion = __APP_VERSION__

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
                <div>{{ LOOK_LABELS[lookOf(model.main)] }}</div>
                <ul>
                  <li v-for="h in model.helpers" :key="h.key">
                    pomocnik — {{ LOOK_LABELS[lookOf(h)] }}
                  </li>
                  <li v-for="a in model.subagents" :key="a.key">
                    subagent {{ a.agentType ?? a.agentId }} — {{ LOOK_LABELS[lookOf(a)] }}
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
      Pirios <span class="version tabular">· wersja {{ appVersion }}</span>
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
.scene :deep(.character-label) {
  padding: 0 0.35rem;
  border-radius: 4px;
  background: rgb(43 43 43 / 0.72);
  color: #fff;
  font-size: 0.72rem;
  white-space: nowrap;
}
.scene :deep(.character-label.subagent) {
  font-size: 0.62rem;
}
/* Zoomed out: subagent tags are dropped, so the people's names do not cover each other. */
.scene :deep(.far .character-label.subagent),
.scene :deep(.compact .character-label.subagent) {
  display: none;
}
/* Pinned to the same point as the name, so it sits right above it however far the view is zoomed. */
.scene :deep(.bubble) {
  margin-top: -1.45rem;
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
.scene :deep(.bubble.error) {
  background: #d33a3a;
  color: #fff;
}
.scene :deep(.bubble.done) {
  background: #2e9e5b;
  color: #fff;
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
.empty {
  color: var(--text-3);
}
</style>
