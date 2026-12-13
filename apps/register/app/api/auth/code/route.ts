import { z } from "zod"

import { PersonaKey, personas } from "@/lib/personas"
import { isSameOrigin, mintCode } from "@/lib/session"

const Body = z.object({ persona: PersonaKey })

/** Called by the sign-in popup. Returns a one-time code valid for 60 seconds. */
export async function POST(request: Request) {
  if (!(await isSameOrigin()))
    return Response.json({ error: "same-origin only" }, { status: 403 })
  const body = Body.safeParse(await request.json().catch(() => null))
  if (!body.success || !personas[body.data.persona].available) {
    return Response.json({ error: "unknown persona" }, { status: 400 })
  }
  return Response.json(
    { code: mintCode(body.data.persona) },
    { headers: { "cache-control": "no-store" } }
  )
}
