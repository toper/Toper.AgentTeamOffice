import type { RouteLocationNormalized, RouteLocationRaw } from 'vue-router'
import { useAuthStore } from './stores/auth'

export async function authGuard(to: RouteLocationNormalized): Promise<true | RouteLocationRaw> {
  // The link page signs in by itself (also over an existing session), so it needs no session check.
  if (to.meta.linkLogin) return true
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
  if (to.meta.noViewer && auth.me.isViewer) return '/'
  if (to.meta.admin && !auth.me.isAdmin) return '/'
  return true
}
