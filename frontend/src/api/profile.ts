import { api } from './http'
import type { ApiKeyView, CreatedKey, HookConfig, HookOs } from './types'

export const listMyKeys = () => api<ApiKeyView[]>('/api/profile/keys')
export const createKey = (name: string) => api<CreatedKey>('/api/profile/keys', { method: 'POST', body: { name } })
export const revokeMyKey = (id: number) => api(`/api/profile/keys/${id}`, { method: 'DELETE' })
export const changePassword = (current: string, next: string) =>
  api('/api/profile/password', { method: 'POST', body: { current, new: next } })
/** null = back to the default character. */
export const setMyCharacter = (character: string | null) =>
  api('/api/profile/character', { method: 'PUT', body: { character } })
/** The plaintext key goes in the body, never in the URL. */
export const getHookConfig = (os: HookOs, key: string) =>
  api<HookConfig>('/api/profile/hook-config', { method: 'POST', body: { os, key } })
