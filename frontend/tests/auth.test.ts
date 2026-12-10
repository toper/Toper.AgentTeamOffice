import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import type { RouteLocationNormalized, Router } from 'vue-router'
import { useAuthStore } from '../src/stores/auth'
import { useOfficeStore } from '../src/stores/office'
import { authGuard } from '../src/routerGuard'
import { redirectToLoginIfLoggedOut } from '../src/sessionLost'
import { safeRedirect } from '../src/safeRedirect'
import { session, user } from './fixtures'

const me = { id: 1, displayName: 'A', isAdmin: false }
const reply = (status: number, body?: unknown) =>
  Promise.resolve(new Response(body === undefined ? null : JSON.stringify(body), { status }))
const route = (path: string, meta: object = {}) => ({ path, fullPath: path, meta }) as unknown as RouteLocationNormalized

describe('auth', () => {
  beforeEach(() => setActivePinia(createPinia()))
  afterEach(() => vi.unstubAllGlobals())

  it('logout_clears_me_and_office_even_when_post_fails', async () => {
    const auth = useAuthStore()
    auth.me = me as never
    const office = useOfficeStore()
    office.applySnapshot({ deskCount: 1, users: [user(1)], sessions: [session('1:a', 1, '2026-12-10T10:00:00+00:00')], subagents: [] })
    vi.stubGlobal('fetch', () => reply(500))

    await expect(auth.logout()).rejects.toThrow()
    expect(auth.me).toBeNull()
    expect(office.users.size).toBe(0)
    expect(office.sessions.size).toBe(0)
  })

  it('guard_non_401_error_goes_to_login_with_error_and_retries_later', async () => {
    const auth = useAuthStore()
    vi.stubGlobal('fetch', () => reply(503))
    expect(await authGuard(route('/'))).toEqual({ path: '/login', query: { error: 'unavailable' } })
    expect(auth.loaded).toBe(false)
    expect(await authGuard(route('/login', { public: true }))).toBe(true)
  })

  it('guard_401_redirects_to_login_with_redirect', async () => {
    vi.stubGlobal('fetch', () => reply(401))
    expect(await authGuard(route('/profile'))).toEqual({ path: '/login', query: { redirect: '/profile' } })
  })

  it('guard_redirects_viewer_from_profile_and_admin_to_office', async () => {
    vi.stubGlobal('fetch', () => reply(200, { ...me, displayName: 'Podgląd', isViewer: true }))
    expect(await authGuard(route('/profile', { noViewer: true }))).toBe('/')
    expect(await authGuard(route('/admin', { admin: true, noViewer: true }))).toBe('/')
    expect(await authGuard(route('/'))).toBe(true)
  })

  it('lost_connection_redirects_only_when_logged_out', async () => {
    const replace = vi.fn()
    const router = { replace, currentRoute: { value: { fullPath: '/x' } } } as unknown as Router
    const auth = useAuthStore()

    vi.stubGlobal('fetch', () => reply(200, me))
    await redirectToLoginIfLoggedOut(auth, router)
    expect(replace).not.toHaveBeenCalled()

    vi.stubGlobal('fetch', () => reply(503))
    await redirectToLoginIfLoggedOut(auth, router)
    expect(replace).not.toHaveBeenCalled()

    vi.stubGlobal('fetch', () => reply(401))
    await redirectToLoginIfLoggedOut(auth, router)
    expect(replace).toHaveBeenCalledWith({ path: '/login', query: { redirect: '/x' } })
  })

  it('lost_connection_is_ignored_after_a_deliberate_logout', async () => {
    const replace = vi.fn()
    const router = { replace, currentRoute: { value: { fullPath: '/x' } } } as unknown as Router
    const auth = useAuthStore()
    auth.me = me as never

    // Loss reported while the session check is in flight and the user logs out meanwhile.
    let answer!: (r: Response) => void
    vi.stubGlobal('fetch', () => new Promise<Response>(resolve => (answer = resolve)))
    const checking = redirectToLoginIfLoggedOut(auth, router)
    vi.stubGlobal('fetch', () => reply(204))
    await auth.logout()
    answer(new Response(null, { status: 401 }))
    await checking
    expect(replace).not.toHaveBeenCalled()

    // Loss reported after the logout.
    const fetch = vi.fn(() => reply(401))
    vi.stubGlobal('fetch', fetch)
    await redirectToLoginIfLoggedOut(auth, router)
    expect(replace).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()

    // A new login re-enables the check.
    vi.stubGlobal('fetch', (url: string) => (url.endsWith('/me') ? reply(200, me) : reply(204)))
    await auth.login('a', 'b')
    vi.stubGlobal('fetch', () => reply(401))
    await redirectToLoginIfLoggedOut(auth, router)
    expect(replace).toHaveBeenCalledTimes(1)
  })
})

describe('login link', () => {
  beforeEach(() => setActivePinia(createPinia()))
  afterEach(() => vi.unstubAllGlobals())

  it('loginWithLink_posts_token_and_loads_me', async () => {
    const auth = useAuthStore()
    auth.loggedOut = true
    const pluginMe = { ...me, isPluginAccount: true }
    const fetch = vi.fn((url: string, _init?: RequestInit) => (url.endsWith('/me') ? reply(200, pluginMe) : reply(204)))
    vi.stubGlobal('fetch', fetch)
    const before = auth.generation

    await auth.loginWithLink('token-0123456789abcdef')

    expect(fetch).toHaveBeenCalledTimes(2)
    const [url, init] = fetch.mock.calls[0]!
    expect(url).toBe('/api/auth/login-link')
    expect(init?.method).toBe('POST')
    expect(JSON.parse(init?.body as string)).toEqual({ token: 'token-0123456789abcdef' })
    expect(fetch.mock.calls[1]![0]).toBe('/api/auth/me')
    expect(auth.me).toEqual(pluginMe)
    expect(auth.loggedOut).toBe(false)
    expect(auth.generation).toBeGreaterThan(before)
  })

  it('guard_allows_link_route_even_when_logged_in', async () => {
    const auth = useAuthStore()
    auth.me = me as never
    auth.loaded = true
    const fetch = vi.fn(() => reply(200, me))
    vi.stubGlobal('fetch', fetch)

    expect(await authGuard(route('/login/link', { public: true, linkLogin: true }))).toBe(true)
    // Not loaded yet (fresh tab opened from the link): no session check needed either.
    setActivePinia(createPinia())
    expect(await authGuard(route('/login/link', { public: true, linkLogin: true }))).toBe(true)
    expect(fetch).not.toHaveBeenCalled()
  })
})

describe('auth session generation', () => {
  beforeEach(() => setActivePinia(createPinia()))
  afterEach(() => vi.unstubAllGlobals())

  const relogin = async (auth: ReturnType<typeof useAuthStore>, newUser: object) => {
    vi.stubGlobal('fetch', () => reply(204))
    await auth.logout()
    vi.stubGlobal('fetch', (url: string) => (url.endsWith('/me') ? reply(200, newUser) : reply(204)))
    await auth.login('b', 'b')
  }

  it('stale_me_success_after_logout_and_relogin_does_not_overwrite_new_user', async () => {
    const auth = useAuthStore()
    let answer!: (r: Response) => void
    vi.stubGlobal('fetch', () => new Promise<Response>(resolve => (answer = resolve)))
    const stale = auth.fetchMe()
    const newUser = { id: 2, displayName: 'B', isAdmin: false }
    // The old pending call keeps its resolver; swap fetch for the logout/login flow.
    const pending = answer
    await relogin(auth, newUser)
    pending(new Response(JSON.stringify(me), { status: 200 }))
    await stale
    expect(auth.me).toEqual(newUser)
  })

  it('stale_me_401_after_logout_and_relogin_does_not_clear_new_user', async () => {
    const auth = useAuthStore()
    let answer!: (r: Response) => void
    vi.stubGlobal('fetch', () => new Promise<Response>(resolve => (answer = resolve)))
    const stale = auth.fetchMe()
    const pending = answer
    const newUser = { id: 2, displayName: 'B', isAdmin: false }
    await relogin(auth, newUser)
    pending(new Response(null, { status: 401 }))
    await stale
    expect(auth.me).toEqual(newUser)
  })
})

describe('safeRedirect', () => {
  it.each([
    ['/office?x=1', '/office?x=1'],
    ['/', '/'],
    ['//evil.com', '/'],
    [String.raw`/\evil.com`, '/'],
    ['https://evil.com', '/'],
    ['evil', '/'],
    [undefined, '/'],
    [['/a'], '/'],
  ])('%s -> %s', (input, expected) => expect(safeRedirect(input)).toBe(expected))
})
