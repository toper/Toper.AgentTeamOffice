import { createRouter, createWebHistory } from 'vue-router'
import { authGuard } from './routerGuard'
import LoginView from './views/LoginView.vue'
import LoginLinkView from './views/LoginLinkView.vue'
import OfficeView from './views/OfficeView.vue'
import ProfileView from './views/ProfileView.vue'
import AdminView from './views/AdminView.vue'

declare module 'vue-router' {
  interface RouteMeta {
    public?: boolean
    admin?: boolean
    linkLogin?: boolean
    /** Not for the view-only account (redirected to the office). */
    noViewer?: boolean
  }
}

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/login', component: LoginView, meta: { public: true } },
    { path: '/login/link', component: LoginLinkView, meta: { public: true, linkLogin: true } },
    { path: '/', component: OfficeView },
    { path: '/profile', component: ProfileView, meta: { noViewer: true } },
    { path: '/admin', component: AdminView, meta: { admin: true, noViewer: true } },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
})

router.beforeEach(authGuard)
