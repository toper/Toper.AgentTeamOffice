import { createRouter, createWebHistory } from 'vue-router'
import { authGuard } from './routerGuard'
import LoginView from './views/LoginView.vue'
import OfficeView from './views/OfficeView.vue'
import ProfileView from './views/ProfileView.vue'
import AdminView from './views/AdminView.vue'

declare module 'vue-router' {
  interface RouteMeta {
    public?: boolean
    admin?: boolean
  }
}

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/login', component: LoginView, meta: { public: true } },
    { path: '/', component: OfficeView },
    { path: '/profile', component: ProfileView },
    { path: '/admin', component: AdminView, meta: { admin: true } },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
})

router.beforeEach(authGuard)
