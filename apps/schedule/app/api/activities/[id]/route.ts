import { api } from "@capitcalc/backend/api"

import { read, schedule } from "@/lib/backend"

export async function GET(_request: Request, ctx: RouteContext<"/api/activities/[id]">) {
  const { id } = await ctx.params
  return read(() => schedule.backend.query(api.schedule.activity, { activityId: id }))
}
