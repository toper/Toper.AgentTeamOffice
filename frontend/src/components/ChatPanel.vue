<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { MAX_CHAT_NICK, MAX_CHAT_TEXT, useChatStore } from '../stores/chat'

/**
 * The office chat on the right of the scene: everyone watching reads and writes. Users write under their
 * display name; on the shared view-only account (`guest`) a nickname can be given.
 */
const props = defineProps<{
  guest: boolean
  online: boolean
  send: (text: string, nick: string | null) => Promise<void>
}>()

const chat = useChatStore()
const COLLAPSED_KEY = 'chatCollapsed'

function readCollapsed(): boolean {
  try {
    return localStorage.getItem(COLLAPSED_KEY) === '1'
  } catch {
    return false
  }
}

const collapsed = ref(readCollapsed())
/** Messages that arrived while the panel was collapsed. */
const unread = ref(0)
const draft = ref('')
const sending = ref(false)
const error = ref<string | null>(null)
const list = ref<HTMLElement>()
const nickInput = ref(chat.nick)

const canSend = computed(() => props.online && !sending.value && draft.value.trim().length > 0)

function toggle() {
  collapsed.value = !collapsed.value
  try {
    localStorage.setItem(COLLAPSED_KEY, collapsed.value ? '1' : '0')
  } catch {
    // Not remembered.
  }
  if (!collapsed.value) {
    unread.value = 0
    void scrollToEnd(true)
  }
}

/** Follows new messages only when the reader is already at the bottom (or `force`). */
async function scrollToEnd(force = false) {
  const el = list.value
  const atBottom = !el || el.scrollHeight - el.scrollTop - el.clientHeight < 40
  await nextTick()
  if (list.value && (force || atBottom)) list.value.scrollTop = list.value.scrollHeight
}

watch(
  () => chat.messages.at(-1)?.id,
  (last, previous) => {
    if (last === undefined) return
    if (collapsed.value && previous !== undefined && last > previous) unread.value++
    void scrollToEnd(previous === undefined)
  },
  { immediate: true },
)

function saveNick() {
  chat.setNick(nickInput.value.trim())
  nickInput.value = chat.nick
}

async function submit() {
  if (!canSend.value) return
  // Cleared right away, so whatever is typed while the message is on its way is kept.
  const text = draft.value.trim()
  draft.value = ''
  sending.value = true
  error.value = null
  try {
    await props.send(text, props.guest ? chat.nick || null : null)
    void scrollToEnd(true)
  } catch (e) {
    error.value = reason(e)
    if (draft.value.trim() === '') draft.value = text // Give the unsent text back.
  } finally {
    sending.value = false
  }
}

/** SignalR prefixes server errors ("An unexpected error occurred invoking 'SendChat' on the server. HubException: …"). */
function reason(e: unknown): string {
  const text = e instanceof Error ? e.message : String(e)
  const hub = text.indexOf('HubException: ')
  if (hub >= 0) return text.slice(hub + 'HubException: '.length)
  return 'Nie udało się wysłać wiadomości.'
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault()
    void submit()
  }
}

const time = (iso: string) => new Date(iso).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })
</script>

<template>
  <aside class="chat" :class="{ collapsed }" aria-label="Czat">
    <header>
      <h2 v-if="!collapsed">Czat</h2>
      <button
        type="button"
        class="toggle"
        :aria-expanded="!collapsed"
        :title="collapsed ? 'Pokaż czat' : 'Ukryj czat'"
        @click="toggle"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 5h16v11H8l-4 4z" />
        </svg>
        <span v-if="collapsed" class="visually-hidden">Pokaż czat</span>
        <span v-else class="visually-hidden">Ukryj czat</span>
        <span v-if="collapsed && unread > 0" class="badge tabular" aria-label="nowe wiadomości">{{ unread }}</span>
      </button>
    </header>

    <template v-if="!collapsed">
      <ol ref="list" class="messages" aria-live="polite" aria-relevant="additions">
        <li v-if="chat.messages.length === 0" class="empty">Nikt jeszcze nic nie napisał. Przywitaj się!</li>
        <li v-for="m in chat.messages" :key="m.id">
          <div class="meta">
            <strong :style="{ color: m.color }">{{ m.author }}</strong>
            <span v-if="m.guest" class="guest">gość</span>
            <time class="tabular" :datetime="m.at">{{ time(m.at) }}</time>
          </div>
          <p>{{ m.text }}</p>
        </li>
      </ol>

      <form @submit.prevent="submit">
        <label v-if="guest" class="nick">
          <span>Podpis</span>
          <input
            v-model="nickInput"
            :maxlength="MAX_CHAT_NICK"
            placeholder="Podgląd"
            autocomplete="nickname"
            @change="saveNick"
            @blur="saveNick"
          />
        </label>
        <textarea
          v-model="draft"
          rows="2"
          :maxlength="MAX_CHAT_TEXT"
          :placeholder="online ? 'Napisz coś… (Enter wysyła)' : 'Brak połączenia…'"
          aria-label="Wiadomość"
          :disabled="!online"
          @keydown="onKeydown"
        ></textarea>
        <div class="actions">
          <span v-if="error" class="error" role="alert">{{ error }}</span>
          <span v-else-if="draft.length > MAX_CHAT_TEXT - 50" class="count tabular">{{ draft.length }}/{{ MAX_CHAT_TEXT }}</span>
          <button type="submit" class="send" :disabled="!canSend">Wyślij</button>
        </div>
      </form>
    </template>
  </aside>
</template>

<style scoped>
.chat {
  display: flex;
  flex-direction: column;
  width: 20rem;
  min-height: 0;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--surface);
  box-shadow: var(--shadow-soft);
  overflow: hidden;
}
.chat.collapsed {
  width: auto;
}
header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  padding: 0.5rem 0.5rem 0.5rem 0.9rem;
  border-bottom: 1px solid var(--line);
}
.collapsed header {
  padding: 0.5rem;
  border-bottom: 0;
}
h2 {
  margin: 0;
  font-size: 0.95rem;
}
.toggle {
  position: relative;
  display: grid;
  place-items: center;
  width: 2rem;
  height: 2rem;
  padding: 0;
  border: 1px solid var(--border);
  border-radius: var(--radius-small);
  background: transparent;
  color: var(--text-2);
  cursor: pointer;
}
.toggle:hover {
  background: var(--hover);
}
.toggle svg {
  width: 1.1rem;
  height: 1.1rem;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linejoin: round;
}
.badge {
  position: absolute;
  top: -0.4rem;
  right: -0.4rem;
  min-width: 1.1rem;
  padding: 0 0.25rem;
  border-radius: 999px;
  background: var(--accent);
  color: var(--button-text);
  font-size: 0.7rem;
  font-weight: 700;
  line-height: 1.1rem;
}
.messages {
  flex: 1;
  min-height: 8rem;
  margin: 0;
  padding: 0.6rem 0.9rem;
  list-style: none;
  overflow-y: auto;
  overscroll-behavior: contain;
}
.messages li + li {
  margin-top: 0.6rem;
}
.meta {
  display: flex;
  align-items: baseline;
  gap: 0.4rem;
  font-size: 0.8rem;
}
.meta strong {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.guest {
  padding: 0 0.35rem;
  border: 1px solid var(--badge-border);
  border-radius: 999px;
  background: var(--badge-bg);
  color: var(--text-2);
  font-size: 0.68rem;
}
time {
  margin-left: auto;
  color: var(--text-3);
  font-size: 0.72rem;
}
.messages p {
  margin: 0.1rem 0 0;
  font-size: 0.88rem;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}
.empty {
  color: var(--text-3);
  font-size: 0.85rem;
}
form {
  display: flex;
  flex-direction: column;
  gap: 0.45rem;
  padding: 0.6rem 0.9rem 0.75rem;
  border-top: 1px solid var(--line);
}
.nick {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  font-size: 0.8rem;
  color: var(--text-2);
}
input,
textarea {
  box-sizing: border-box;
  width: 100%;
  padding: 0.4rem 0.55rem;
  border: 1px solid var(--border);
  border-radius: var(--radius-small);
  background: var(--surface-2);
  color: var(--text);
  font: inherit;
  font-size: 0.88rem;
}
.nick input {
  flex: 1;
  padding: 0.25rem 0.5rem;
}
textarea {
  resize: none;
}
input:focus-visible,
textarea:focus-visible,
button:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 1px;
}
.actions {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}
.error {
  color: var(--error);
  font-size: 0.78rem;
}
.count {
  color: var(--text-3);
  font-size: 0.75rem;
}
.send {
  margin-left: auto;
  padding: 0.35rem 0.9rem;
  border: 0;
  border-radius: var(--radius-small);
  background: var(--button);
  color: var(--button-text);
  font: inherit;
  font-size: 0.85rem;
  font-weight: 600;
  cursor: pointer;
}
.send:disabled {
  opacity: 0.5;
  cursor: default;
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
@media (max-width: 900px) {
  .chat,
  .chat.collapsed {
    width: auto;
  }
  .messages {
    max-height: 16rem;
  }
}
</style>
