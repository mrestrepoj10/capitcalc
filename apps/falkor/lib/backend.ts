import "server-only"

import { authRoutes, sessionView } from "@capitcalc/backend/server"

/** Falkor Surface's own sign-in: its key, its session cookie. Every persona may view it. */
export const falkor = { auth: authRoutes("falkor") }

const noStore = { "cache-control": "no-store" }

/** Runs `read` for a signed-in caller of this app, otherwise answers 401. */
export async function withSession(read: () => Response | Promise<Response>): Promise<Response> {
  const session = await sessionView("falkor").catch(() => null)
  if (!session) return Response.json({ error: "Falkor Surface is unavailable" }, { status: 502, headers: noStore })
  if (session.state !== "signed-in") return Response.json({ error: "sign in first" }, { status: 401, headers: noStore })
  return read()
}

export function json(body: unknown) {
  return Response.json(body, { headers: noStore })
}
