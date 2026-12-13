import { api } from "@capitcalc/backend/api"
import { errorResponse } from "@capitcalc/backend/server"

import { pid } from "@/lib/backend"

export async function GET(_request: Request, ctx: RouteContext<"/api/drawings/[number]">) {
  const { number } = await ctx.params
  try {
    return Response.json(await pid.backend.query(api.pid.drawing, { number }), { headers: { "cache-control": "no-store" } })
  } catch (error) {
    return errorResponse(error)
  }
}
