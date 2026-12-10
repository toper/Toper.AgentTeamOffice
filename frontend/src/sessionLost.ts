import type { Router } from 'vue-router'
import type { useAuthStore } from './stores/auth'

/**
 * After the live connection dropped: if the session expired, send the user to /login (keeping the way back).
 * Does nothing after a deliberate logout (that flow navigates to /login itself).
 */
export async function redirectToLoginIfLoggedOut(auth: ReturnType<typeof useAuthStore>, router: Router): Promise<void> {
  if (auth.loggedOut) return
  const started = auth.generation
  try {
    await auth.fetchMe()
  } catch {
    return // Server unreachable: keep the current view, the hub keeps retrying.
  }
  if (!auth.me && !auth.loggedOut && auth.generation === started) await router.replace({ path: '/login', query: { redirect: router.currentRoute.value.fullPath } })
}
