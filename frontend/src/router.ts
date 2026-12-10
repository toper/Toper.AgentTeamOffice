import { createRouter, createWebHistory } from 'vue-router'
import { defineComponent, h } from 'vue'
import { useAuthStore } from './stores/auth'
import LoginView from './views/LoginView.vue'
import OfficeView from './views/OfficeView.vue'

declare module 'vue-router' {
  interface RouteMeta {
    public?: boolean
    admin?: boolean
  }
}

// Placeholder until the profile and admin views exist.
const Soon = defineComponent({ render: () => h('p', 'Wkrótce.') })

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/login', component: LoginView, meta: { public: true } },
    { path: '/', component: OfficeView },
    { path: '/profile', component: Soon },
    { path: '/admin', component: Soon, meta: { admin: true } },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
})

router.beforeEach(async to => {
  const auth = useAuthStore()
  if (!auth.loaded) await auth.fetchMe()
  if (to.meta.public) return auth.me ? '/' : true
  if (!auth.me) return { path: '/login', query: { redirect: to.fullPath } }
  if (to.meta.admin && !auth.me.isAdmin) return '/'
  return true
})
