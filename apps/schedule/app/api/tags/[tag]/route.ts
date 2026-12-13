import { api } from "@capitcalc/backend/api"
import { errorResponse } from "@capitcalc/backend/server"

import { schedule } from "@/lib/backend"

/** The activities the relationship index links a tag to; 404 with `activities: null` when none. */
export async function GET(_request: Request, ctx: RouteContext<"/api/tags/[tag]">) {
  const { tag } = await ctx.params
  try {
    const activities = await schedule.backend.query(api.schedule.tagActivities, { tag })
    const headers = { "cache-control": "no-store" }
    if (!activities?.length) return Response.json({ tag, activities: null, error: `no activity in the schedule is linked to ${tag}` }, { status: 404, headers })
    return Response.json({ tag, activities }, { headers })
  } catch (error) {
    return errorResponse(error)
  }
}
