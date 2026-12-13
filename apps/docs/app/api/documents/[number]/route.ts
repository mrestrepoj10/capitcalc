import { api } from "@capitcalc/backend/api"
import { errorResponse } from "@capitcalc/backend/server"

import { docs } from "@/lib/backend"

export async function GET(_request: Request, ctx: RouteContext<"/api/documents/[number]">) {
  const { number } = await ctx.params
  try {
    return Response.json(await docs.backend.query(api.docs.get, { number }), { headers: { "cache-control": "no-store" } })
  } catch (error) {
    return errorResponse(error)
  }
}
