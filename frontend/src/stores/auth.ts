import { defineStore } from 'pinia'
import { ref } from 'vue'
import { api, HttpError } from '../api/http'
import type { Me } from '../api/types'

export const useAuthStore = defineStore('auth', () => {
  const me = ref<Me | null>(null)
  /** True once fetchMe has completed at least once (the router guard waits for it). */
  const loaded = ref(false)

  async function fetchMe(): Promise<Me | null> {
    try {
      me.value = await api<Me>('/api/auth/me')
    } catch (e) {
      if (!(e instanceof HttpError && e.status === 401)) throw e
      me.value = null
    } finally {
      loaded.value = true
    }
    return me.value
  }

  /** Throws HttpError (401 bad credentials, 429 too many attempts). */
  async function login(login: string, password: string): Promise<void> {
    await api('/api/auth/login', { method: 'POST', body: { login, password } })
    await fetchMe()
  }

  async function logout(): Promise<void> {
    await api('/api/auth/logout', { method: 'POST' })
    me.value = null
  }

  return { me, loaded, fetchMe, login, logout }
})
