import { createRouter, createWebHistory } from 'vue-router'
import { defineComponent, h } from 'vue'
import { authGuard } from './routerGuard'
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

router.beforeEach(authGuard)
