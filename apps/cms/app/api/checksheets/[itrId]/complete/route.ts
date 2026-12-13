import { api } from "@capitcalc/backend/api"
import { errorResponse, isSameOrigin } from "@capitcalc/backend/server"

import { cms } from "@/lib/backend"

/** Submit a check sheet as complete. Permission comes from the session, never the client. */
export async function POST(request: Request, ctx: RouteContext<"/api/checksheets/[itrId]/complete">) {
  if (!(await isSameOrigin())) return Response.json({ error: "same-origin only" }, { status: 403 })
  const { itrId } = await ctx.params
  const body = (await request.json().catch(() => null)) as { result?: unknown; comment?: unknown } | null
  if (body?.result !== "Pass" && body?.result !== "N/A") return Response.json({ error: "result must be Pass or N/A" }, { status: 400 })
  try {
    const result = await cms.backend.mutation(api.cms.submitCompletion, {
      itrId,
      result: body.result,
      ...(typeof body.comment === "string" ? { comment: body.comment } : {}),
    })
    return Response.json(result)
  } catch (error) {
    return errorResponse(error)
  }
}
