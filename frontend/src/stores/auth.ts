import { defineStore } from 'pinia'
import { ref } from 'vue'
import { api, HttpError } from '../api/http'
import type { Me } from '../api/types'
import { useOfficeStore } from './office'

export const useAuthStore = defineStore('auth', () => {
  const me = ref<Me | null>(null)
  /** True once fetchMe has got an answer (user or 401) at least once; a failed attempt is retried. */
  const loaded = ref(false)
  /** Set by a deliberate logout until the next login: session-loss handling must then stay quiet. */
  const loggedOut = ref(false)

  async function fetchMe(): Promise<Me | null> {
    try {
      const answer = await api<Me>('/api/auth/me')
      me.value = loggedOut.value ? null : answer // a logout during the request wins
      loaded.value = true
    } catch (e) {
      if (!(e instanceof HttpError && e.status === 401)) throw e
      me.value = null
      loaded.value = true
    }
    return me.value
  }

  /** Throws HttpError (401 bad credentials, 429 too many attempts). */
  async function login(login: string, password: string): Promise<void> {
    await api('/api/auth/login', { method: 'POST', body: { login, password } })
    loggedOut.value = false
    await fetchMe()
  }

  /** Always logs out client-side (and clears the office state), even if the server call fails (then it rethrows). */
  async function logout(): Promise<void> {
    loggedOut.value = true
    try {
      await api('/api/auth/logout', { method: 'POST' })
    } finally {
      me.value = null
      useOfficeStore().reset()
    }
  }

  return { me, loaded, loggedOut, fetchMe, login, logout }
})
