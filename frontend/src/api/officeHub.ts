import { HubConnectionBuilder } from '@microsoft/signalr'
import type { useChatStore } from '../stores/chat'
import type { useOfficeStore } from '../stores/office'
import { officeDeltaKinds, type ChatMessage, type OfficeSnapshot } from './types'

type OfficeStore = ReturnType<typeof useOfficeStore>
type ChatStore = ReturnType<typeof useChatStore>

/** Delay before each (re)start attempt; the last value repeats. */
export const retryDelaysMs = [0, 2000, 5000, 10000, 30000]

export interface OfficeConnection {
  stop(): Promise<void>
  /** Posts a chat message; rejects with the server's reason (empty text, writing too fast, offline). */
  sendChat(text: string, nick: string | null): Promise<void>
}

/**
 * Connects the store to /hubs/office. The server sends a full snapshot on every (re)connect,
 * then deltas. A failed start is retried with backoff until it succeeds or stop() is called;
 * after the built-in automatic reconnect gives up the whole cycle starts over.
 * `onLost` runs whenever the connection fails or closes (e.g. to check the session is still valid).
 * With `chat` the office chat (history on every (re)connect, then new messages) goes to that store.
 */
export function connectOffice(
  store: OfficeStore,
  onLost: () => Promise<void> | void = () => {},
  chat?: ChatStore,
): OfficeConnection {
  const connection = new HubConnectionBuilder().withUrl('/hubs/office').withAutomaticReconnect().build()
  let stopped = false

  async function lost() {
    store.connection = 'offline'
    try {
      await onLost()
    } catch {
      // A failing session check must not break the retry loop.
    }
  }

  async function start() {
    for (let attempt = 0; !stopped; attempt++) {
      const delay = retryDelaysMs[Math.min(attempt, retryDelaysMs.length - 1)]
      if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay))
      if (stopped) return
      store.connection = 'connecting'
      chat?.beginSync()
      try {
        await connection.start()
        if (!stopped) store.connection = 'online'
        return
      } catch {
        if (stopped) return // stop() aborted this start: deliberate, not a lost connection.
        await lost()
      }
    }
  }

  connection.on('snapshot', (s: OfficeSnapshot) => store.applySnapshot(s))
  for (const kind of officeDeltaKinds) {
    connection.on(kind, (payload: unknown) => store.applyDelta(kind, payload))
  }
  if (chat) {
    connection.on('chatHistory', (messages: ChatMessage[]) => chat.applyHistory(messages))
    connection.on('chatMessage', (message: ChatMessage) => chat.add(message))
  }
  connection.onreconnecting(() => {
    store.connection = 'connecting'
    chat?.beginSync() // An automatic reconnect is a new server connection: it gets a fresh history.
  })
  connection.onreconnected(() => (store.connection = 'online'))
  connection.onclose(async () => {
    if (stopped) return // Deliberate stop (view left, logout): not a lost connection.
    await lost()
    if (!stopped) await start()
  })

  void start()
  return {
    stop() {
      stopped = true
      return connection.stop()
    },
    sendChat(text, nick) {
      return connection.invoke('SendChat', text, nick)
    },
  }
}
