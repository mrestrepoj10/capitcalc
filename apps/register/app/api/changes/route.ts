import { api } from "@capitcalc/backend/api"
import { errorResponse, isSameOrigin } from "@capitcalc/backend/server"

import { register } from "@/lib/backend"

/** Submit an attribute change for approval. Permission comes from the session, never the client. */
export async function POST(request: Request) {
  if (!(await isSameOrigin())) return Response.json({ error: "same-origin only" }, { status: 403 })
  const body = (await request.json().catch(() => null)) as { objectId?: unknown; attribute?: unknown; value?: unknown } | null
  if (typeof body?.objectId !== "string" || typeof body.attribute !== "string" || typeof body.value !== "string") {
    return Response.json({ error: "objectId, attribute and value are required" }, { status: 400 })
  }
  try {
    const result = await register.backend.mutation(api.register.submitChange, {
      objectId: body.objectId,
      attribute: body.attribute,
      value: body.value,
    })
    return Response.json(result)
  } catch (error) {
    return errorResponse(error)
  }
}
