import "server-only"

import { authRoutes, sessionView } from "@capitcalc/backend/server"

/** The ECL's own sign-in: its key, its session cookie. Every persona may read it. */
export const ecl = { auth: authRoutes("ecl") }

const noStore = { "cache-control": "no-store" }

/** Runs `read` for a signed-in caller of this app, otherwise answers 401. */
export async function withSession(read: () => Response | Promise<Response>): Promise<Response> {
  const session = await sessionView("ecl").catch(() => null)
  if (!session) return Response.json({ error: "ECL is unavailable" }, { status: 502, headers: noStore })
  if (session.state !== "signed-in") return Response.json({ error: "sign in first" }, { status: 401, headers: noStore })
  return read()
}

export function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: noStore })
}
