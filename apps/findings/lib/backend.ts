import "server-only"

import { appBackend, authRoutes, errorResponse, isSameOrigin, sessionView } from "@capitcalc/backend/server"

/** The findings app's own sign-in, session cookie and backend calls. */
export const findings = { auth: authRoutes("findings"), backend: appBackend("findings") }

const noStore = { "cache-control": "no-store" }

export function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: noStore })
}

/** Runs `read` for a signed-in caller of this app, otherwise answers 401. */
export async function withSession(read: () => Response | Promise<Response>): Promise<Response> {
  const session = await sessionView("findings").catch(() => null)
  if (!session) return json({ error: "Validation findings are unavailable" }, 502)
  if (session.state !== "signed-in") return json({ error: "sign in first" }, 401)
  try {
    return await read()
  } catch (error) {
    return errorResponse(error)
  }
}

/** A state change: only this app's own pages may ask, and the backend decides who may. */
export async function withWrite(write: () => Promise<Response>): Promise<Response> {
  if (!(await isSameOrigin())) return json({ error: "same-origin only" }, 403)
  try {
    return await write()
  } catch (error) {
    return errorResponse(error)
  }
}
