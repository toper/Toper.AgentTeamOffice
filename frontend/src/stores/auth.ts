import { defineStore } from 'pinia'
import { ref } from 'vue'
import { api, HttpError } from '../api/http'
import type { Me } from '../api/types'
import { useChatStore } from './chat'
import { useOfficeStore } from './office'

export const useAuthStore = defineStore('auth', () => {
  const me = ref<Me | null>(null)
  /** True once fetchMe has got an answer (user or 401) at least once; a failed attempt is retried. */
  const loaded = ref(false)
  /** Set by a deliberate logout until the next login: session-loss handling must then stay quiet. */
  const loggedOut = ref(false)

  /** Bumped by every login and logout; a /me answer is applied only if no such change happened meanwhile. */
  const generation = ref(0)

  async function fetchMe(): Promise<Me | null> {
    const started = generation.value
    try {
      const answer = await api<Me>('/api/auth/me')
      if (generation.value === started) {
        me.value = answer
        loaded.value = true
      }
    } catch (e) {
      if (!(e instanceof HttpError && e.status === 401)) throw e
      if (generation.value === started) {
        me.value = null
        loaded.value = true
      }
    }
    return me.value
  }

  /** Throws HttpError (401 bad credentials, 429 too many attempts). */
  async function login(login: string, password: string): Promise<void> {
    generation.value++
    await api('/api/auth/login', { method: 'POST', body: { login, password } })
    generation.value++
    loggedOut.value = false
    await fetchMe()
  }

  /** Signs in with a one-time login link token. Throws HttpError (401 invalid, used or expired token). */
  async function loginWithLink(token: string): Promise<void> {
    generation.value++
    await api('/api/auth/login-link', { method: 'POST', body: { token } })
    generation.value++
    loggedOut.value = false
    await fetchMe()
  }

  /** Always logs out client-side (and clears the office state), even if the server call fails (then it rethrows). */
  async function logout(): Promise<void> {
    generation.value++
    loggedOut.value = true
    try {
      await api('/api/auth/logout', { method: 'POST' })
    } finally {
      me.value = null
      useOfficeStore().reset()
      useChatStore().reset()
    }
  }

  return { me, loaded, loggedOut, generation, fetchMe, login, loginWithLink, logout }
})
