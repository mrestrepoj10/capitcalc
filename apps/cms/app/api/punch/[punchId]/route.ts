import { api } from "@capitcalc/backend/api"
import { errorResponse } from "@capitcalc/backend/server"

import { cms } from "@/lib/backend"

export async function GET(_request: Request, ctx: RouteContext<"/api/punch/[punchId]">) {
  const { punchId } = await ctx.params
  try {
    return Response.json(await cms.backend.query(api.cms.punchItem, { punchId }), { headers: { "cache-control": "no-store" } })
  } catch (error) {
    return errorResponse(error)
  }
}
