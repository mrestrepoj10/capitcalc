import { api } from "@capitcalc/backend/api"
import { errorResponse, isSameOrigin } from "@capitcalc/backend/server"

import { cms } from "@/lib/backend"

/** Raise a punch item on a tag. Permission comes from the session, never the client. */
export async function POST(request: Request) {
  if (!(await isSameOrigin())) return Response.json({ error: "same-origin only" }, { status: 403 })
  const body = (await request.json().catch(() => null)) as { tag?: unknown; category?: unknown; description?: unknown } | null
  if (typeof body?.tag !== "string" || (body.category !== "A" && body.category !== "B") || typeof body.description !== "string") {
    return Response.json({ error: "tag, category (A or B) and description are required" }, { status: 400 })
  }
  try {
    return Response.json(await cms.backend.mutation(api.cms.raisePunch, { tag: body.tag, category: body.category, description: body.description }))
  } catch (error) {
    return errorResponse(error)
  }
}
