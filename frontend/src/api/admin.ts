import { api } from './http'
import type { AdminKey, AdminUser } from './types'

export interface CreateUserBody {
  login: string
  displayName: string
  password: string
  color: string
  desk: number | null
  isAdmin: boolean
}

export interface UpdateUserBody {
  displayName: string
  color: string
  desk: number | null
  isAdmin: boolean
  isActive: boolean
}

export const getSettings = () => api<{ deskCount: number }>('/api/admin/settings')
export const listUsers = () => api<AdminUser[]>('/api/admin/users')
export const createUser = (body: CreateUserBody) => api<{ id: number }>('/api/admin/users', { method: 'POST', body })
export const updateUser = (id: number, body: UpdateUserBody) => api(`/api/admin/users/${id}`, { method: 'PUT', body })
/** null = back to the default character. */
export const setUserCharacter = (id: number, character: string | null) =>
  api(`/api/admin/users/${id}/character`, { method: 'PUT', body: { character } })
export const resetPassword = (id: number, password: string) =>
  api(`/api/admin/users/${id}/reset-password`, { method: 'POST', body: { password } })
export const listAllKeys = () => api<AdminKey[]>('/api/admin/keys')
export const revokeAnyKey = (id: number) => api(`/api/admin/keys/${id}`, { method: 'DELETE' })
