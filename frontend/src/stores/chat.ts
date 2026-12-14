import { defineStore } from 'pinia'
import { ref } from 'vue'
import type { ChatMessage } from '../api/types'

/** As many as the server keeps (Office/ChatLog.cs Capacity). */
export const CHAT_CAPACITY = 100
export const MAX_CHAT_TEXT = 500
export const MAX_CHAT_NICK = 24
export const NICK_KEY = 'chatNick'

function readNick(): string {
  try {
    return localStorage.getItem(NICK_KEY) ?? ''
  } catch {
    return '' // Storage blocked or absent (tests).
  }
}

/** The office chat seen by everyone watching: history from the server on (re)connect, then new messages. */
export const useChatStore = defineStore('chat', () => {
  const messages = ref<ChatMessage[]>([])
  /** Nickname of a guest on the shared view-only account; remembered in this browser. */
  const nick = ref(readNick())

  function applyHistory(history: ChatMessage[]) {
    messages.value = history.slice(-CHAT_CAPACITY)
  }

  /** Adds a message once (a reconnect's history may already hold it), keeping order by id. */
  function add(message: ChatMessage) {
    if (messages.value.some(m => m.id === message.id)) return
    const next = [...messages.value, message].sort((a, b) => a.id - b.id)
    messages.value = next.slice(-CHAT_CAPACITY)
  }

  function setNick(value: string) {
    nick.value = value.slice(0, MAX_CHAT_NICK)
    try {
      localStorage.setItem(NICK_KEY, nick.value)
    } catch {
      // Not remembered: it still applies on this page.
    }
  }

  function reset() {
    messages.value = []
  }

  return { messages, nick, applyHistory, add, setNick, reset }
})
