/**
 * Runs `task` until it succeeds or `signal` aborts. After the n-th failure waits `delays[n-1]`
 * (the last delay repeats). Resolves true on success, false when aborted.
 */
export async function retryWithBackoff(
  task: () => Promise<unknown>,
  delays: readonly number[],
  signal: AbortSignal,
  onFailure?: (attempt: number, error: unknown) => void,
): Promise<boolean> {
  for (let attempt = 1; !signal.aborted; attempt++) {
    try {
      await task()
      return !signal.aborted
    } catch (error) {
      if (signal.aborted) return false
      onFailure?.(attempt, error)
    }
    const delay = delays[Math.min(attempt, delays.length) - 1] ?? 0
    await new Promise<void>(resolve => {
      const onAbort = () => {
        clearTimeout(timer)
        resolve()
      }
      const timer = setTimeout(() => {
        signal.removeEventListener('abort', onAbort)
        resolve()
      }, delay)
      signal.addEventListener('abort', onAbort, { once: true })
    })
  }
  return false
}
