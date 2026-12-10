export class HttpError extends Error {
  /** `code`: the `error` field of a JSON error body (e.g. "name_taken"), when the server sent one. */
  constructor(
    public readonly status: number,
    public readonly code: string | null = null,
  ) {
    super(`HTTP ${status}`)
  }
}

async function errorCodeOf(response: Response): Promise<string | null> {
  try {
    const body: unknown = await response.json()
    const code = (body as { error?: unknown } | null)?.error
    return typeof code === 'string' ? code : null
  } catch {
    return null // empty or non-JSON body
  }
}

/** JSON request to the same-origin API (cookie auth). Throws HttpError on non-2xx; 204 yields undefined. */
export async function api<T = void>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const response = await fetch(path, {
    method: init.method ?? 'GET',
    credentials: 'same-origin',
    headers: init.body === undefined ? { Accept: 'application/json' } : { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  })
  if (!response.ok) throw new HttpError(response.status, await errorCodeOf(response))
  if (response.status === 204) return undefined as T
  return (await response.json()) as T
}
