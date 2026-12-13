import "server-only"

import { authRoutes, sessionView } from "@capitcalc/backend/server"

/** The twin's own sign-in: its key, its session cookie. Every persona may view the model. */
export const twin = { auth: authRoutes("twin") }

const noStore = { "cache-control": "no-store" }

/** Runs `read` for a signed-in caller of this app, otherwise answers 401. */
export async function withSession(read: () => Response | Promise<Response>): Promise<Response> {
  const session = await sessionView("twin").catch(() => null)
  if (!session) return Response.json({ error: "the 3D viewer is unavailable" }, { status: 502, headers: noStore })
  if (session.state !== "signed-in") return Response.json({ error: "sign in first" }, { status: 401, headers: noStore })
  return read()
}

export function json(body: unknown, init?: ResponseInit) {
  return Response.json(body, { ...init, headers: { ...noStore, ...init?.headers } })
}
