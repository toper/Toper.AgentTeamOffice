/**
 * Build version shown in the footer: the build's date and time to the minute in Warsaw time,
 * e.g. "2026.12.10-1432". Used by vite.config.ts at build time (env BUILD_VERSION wins when set).
 */
export function formatBuildVersion(date: Date, timeZone = 'Europe/Warsaw'): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date)
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find(p => p.type === type)!.value
  return `${part('year')}.${part('month')}.${part('day')}-${part('hour')}${part('minute')}`
}

/** The version to bake into the bundle: a non-blank BUILD_VERSION, else the current time. */
export function resolveBuildVersion(envValue: string | undefined, now: Date = new Date()): string {
  const fromEnv = envValue?.trim()
  return fromEnv ? fromEnv : formatBuildVersion(now)
}
