import { ref } from 'vue'

/**
 * Dark (default) or light theme. The choice lives in localStorage "theme"; the class `theme-dark`
 * on <html> switches the CSS variables. index.html applies the stored choice before the first paint.
 */
export type Theme = 'light' | 'dark'

export const THEME_KEY = 'theme'
export const DARK_CLASS = 'theme-dark'

/** Only an explicit "light" turns the light theme on; anything else (or no storage) is dark. */
export function storedTheme(storage: Pick<Storage, 'getItem'> | undefined): Theme {
  try {
    return storage?.getItem(THEME_KEY) === 'light' ? 'light' : 'dark'
  } catch {
    return 'dark' // Storage blocked (privacy settings).
  }
}

export function applyTheme(next: Theme, root: Element, storage: Pick<Storage, 'setItem'> | undefined) {
  root.classList.toggle(DARK_CLASS, next === 'dark')
  try {
    storage?.setItem(THEME_KEY, next)
  } catch {
    // Not persisted: the theme still applies for this page.
  }
}

/** Even reading `localStorage` can throw when storage is blocked, so it is resolved defensively. */
function resolveStorage(): Storage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage
  } catch {
    return undefined
  }
}

const browserStorage = resolveStorage()

/** The current theme for components (the top bar toggle, the 3D scene's background). */
export const theme = ref<Theme>(storedTheme(browserStorage))

export function toggleTheme() {
  theme.value = theme.value === 'dark' ? 'light' : 'dark'
  applyTheme(theme.value, document.documentElement, browserStorage)
}
