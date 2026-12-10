import { HubConnectionBuilder, type HubConnection } from '@microsoft/signalr'
import type { useOfficeStore } from '../stores/office'
import { officeDeltaKinds, type OfficeSnapshot } from './types'

type OfficeStore = ReturnType<typeof useOfficeStore>

/**
 * Connects the store to /hubs/office. The server sends a full snapshot on every (re)connect,
 * then deltas. Returns the connection so the caller can stop it.
 */
export function connectOffice(store: OfficeStore): HubConnection {
  const connection = new HubConnectionBuilder().withUrl('/hubs/office').withAutomaticReconnect().build()

  connection.on('snapshot', (s: OfficeSnapshot) => store.applySnapshot(s))
  for (const kind of officeDeltaKinds) {
    connection.on(kind, (payload: unknown) => store.applyDelta(kind, payload))
  }
  connection.onreconnecting(() => (store.connection = 'connecting'))
  connection.onreconnected(() => (store.connection = 'online'))
  connection.onclose(() => (store.connection = 'offline'))

  store.connection = 'connecting'
  connection.start().then(
    () => (store.connection = 'online'),
    () => (store.connection = 'offline'),
  )
  return connection
}
