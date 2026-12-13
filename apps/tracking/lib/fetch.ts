export type JsonResult<T> =
  { ok: true; body: T } | { ok: false; status: number; error: string }

/** Same-origin JSON call to this app's own server; a refusal keeps its status and message. */
export async function callJson<T>(
  path: string,
  body?: unknown
): Promise<JsonResult<T>> {
  try {
    const res = await fetch(path, {
      credentials: "include",
      cache: "no-store",
      ...(body === undefined
        ? {}
        : {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body),
          }),
    })
    const json = (await res.json().catch(() => ({}))) as T & { error?: string }
    return res.ok
      ? { ok: true, body: json }
      : { ok: false, status: res.status, error: json.error ?? res.statusText }
  } catch {
    return {
      ok: false,
      status: 0,
      error: "Material tracking could not be reached",
    }
  }
}
