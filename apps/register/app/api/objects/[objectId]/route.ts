import { api } from "@capitcalc/backend/api"
import { errorResponse } from "@capitcalc/backend/server"

import { register } from "@/lib/backend"

export async function GET(_request: Request, ctx: RouteContext<"/api/objects/[objectId]">) {
  const { objectId } = await ctx.params
  try {
    return Response.json(await register.backend.query(api.register.get, { objectId }), { headers: { "cache-control": "no-store" } })
  } catch (error) {
    return errorResponse(error)
  }
}
