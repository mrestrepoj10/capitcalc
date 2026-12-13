import { api } from "@capitcalc/backend/api"
import { errorResponse, isSameOrigin } from "@capitcalc/backend/server"

import { schedule } from "@/lib/backend"

const day = (value: unknown) => value === null || typeof value === "string"

/**
 * Record progress on an activity of the current schedule. Who may, and what is valid, is the
 * backend's decision: a read-only persona gets its 403, a bad date its 400.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/activities/[id]/progress">) {
  if (!(await isSameOrigin())) return Response.json({ error: "same-origin only" }, { status: 403 })
  const { id } = await ctx.params
  const body = (await request.json().catch(() => null)) as { actualStart?: unknown; actualFinish?: unknown; percentComplete?: unknown } | null
  if (!body || !day(body.actualStart) || !day(body.actualFinish) || typeof body.percentComplete !== "number") {
    return Response.json({ error: "send actualStart and actualFinish (a date or null) and percentComplete (a number)" }, { status: 400 })
  }
  try {
    const result = await schedule.backend.mutation(api.schedule.update, {
      activityId: id,
      actualStart: (body.actualStart as string | null) || null,
      actualFinish: (body.actualFinish as string | null) || null,
      percentComplete: body.percentComplete,
    })
    return Response.json(result, { headers: { "cache-control": "no-store" } })
  } catch (error) {
    return errorResponse(error)
  }
}
