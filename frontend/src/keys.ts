/** Shared helpers for API key tables (profile and admin). */

export function keyStatus(key: { revokedAt: string | null }): 'aktywny' | 'unieważniony' {
  return key.revokedAt === null ? 'aktywny' : 'unieważniony'
}

export function formatDateTime(iso: string | null): string {
  return iso === null ? '—' : new Date(iso).toLocaleString('pl-PL')
}
