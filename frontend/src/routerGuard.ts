import type { RouteLocationNormalized, RouteLocationRaw } from 'vue-router'
import { useAuthStore } from './stores/auth'

export const serverUnavailableMessage = 'Serwer niedostępny, spróbuj ponownie.'

export async function authGuard(to: RouteLocationNormalized): Promise<true | RouteLocationRaw> {
  const auth = useAuthStore()
  if (!auth.loaded) {
    try {
      await auth.fetchMe()
    } catch {
      // Not a 401 (server down / 5xx): show the login page with an explanation instead of a blank view.
      return to.path === '/login' ? true : { path: '/login', query: { error: 'unavailable' } }
    }
  }
  if (to.meta.public) return auth.me ? '/' : true
  if (!auth.me) return { path: '/login', query: { redirect: to.fullPath } }
  if (to.meta.admin && !auth.me.isAdmin) return '/'
  return true
}
