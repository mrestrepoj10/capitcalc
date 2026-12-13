export type JsonResult<T> = { ok: true; status: number; body: T } | { ok: false; status: number; error: string }

/** Same-origin JSON call to this app's own API; a refusal keeps its status and message. */
export async function getJson<T>(path: string, init?: RequestInit): Promise<JsonResult<T>> {
  try {
    const res = await fetch(path, { credentials: "include", cache: "no-store", ...init })
    const body = (await res.json().catch(() => ({}))) as T & { error?: string }
    return res.ok ? { ok: true, status: res.status, body } : { ok: false, status: res.status, error: body.error ?? res.statusText }
  } catch {
    return { ok: false, status: 0, error: "the Document Register could not be reached" }
  }
}

export function postJson<T>(path: string, body: unknown): Promise<JsonResult<T>> {
  return getJson<T>(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
}
