export type JsonResult<T> = { ok: true; body: T } | { ok: false; status: number; error: string }

/** Same-origin JSON read from this app's own server; a refusal keeps its status and message. */
export async function getJson<T>(path: string): Promise<JsonResult<T>> {
  try {
    const res = await fetch(path, { credentials: "include", cache: "no-store" })
    const body = (await res.json().catch(() => ({}))) as T & { error?: string }
    return res.ok ? { ok: true, body } : { ok: false, status: res.status, error: body.error ?? res.statusText }
  } catch {
    return { ok: false, status: 0, error: "Falkor Surface could not be reached" }
  }
}
