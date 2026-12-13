import { z } from "zod"

import { sessionView } from "@/lib/personas"
import { isSameOrigin, redeemCode } from "@/lib/session"

const Body = z.object({ code: z.string().min(1).max(1024) })

/** Called by the framed app with the code the popup handed it. Sets the partitioned session cookie. */
export async function POST(request: Request) {
  if (!(await isSameOrigin()))
    return Response.json({ error: "same-origin only" }, { status: 403 })
  const body = Body.safeParse(await request.json().catch(() => null))
  const persona = body.success ? await redeemCode(body.data.code) : null
  if (!persona)
    return Response.json(
      { error: "code invalid, expired or already used" },
      { status: 401 }
    )
  return Response.json(sessionView(persona), {
    headers: { "cache-control": "no-store" },
  })
}
