import { api } from "@capitcalc/backend/api"
import { errorResponse } from "@capitcalc/backend/server"

import { cms } from "@/lib/backend"

export async function GET(_request: Request, ctx: RouteContext<"/api/checksheets/[itrId]">) {
  const { itrId } = await ctx.params
  try {
    return Response.json(await cms.backend.query(api.cms.checksheet, { itrId }), { headers: { "cache-control": "no-store" } })
  } catch (error) {
    return errorResponse(error)
  }
}
