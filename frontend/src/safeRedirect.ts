/** Accepts only same-origin paths: a single leading `/`, not `//host` or `/\host`. */
export function safeRedirect(value: unknown): string {
  return typeof value === 'string' && /^\/(?![/\\])/.test(value) ? value : '/'
}
