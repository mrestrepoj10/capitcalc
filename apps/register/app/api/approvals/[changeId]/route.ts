import { api } from "@capitcalc/backend/api"
import type { Id } from "@capitcalc/backend/model"
import { errorResponse, isSameOrigin } from "@capitcalc/backend/server"

import { register } from "@/lib/backend"

/** Approve or reject a pending change. Only the approver's session may; the backend decides. */
export async function POST(request: Request, ctx: RouteContext<"/api/approvals/[changeId]">) {
  if (!(await isSameOrigin())) return Response.json({ error: "same-origin only" }, { status: 403 })
  const { changeId } = await ctx.params
  const body = (await request.json().catch(() => null)) as { decision?: unknown; comment?: unknown } | null
  if (body?.decision !== "approve" && body?.decision !== "reject") {
    return Response.json({ error: "decision must be approve or reject" }, { status: 400 })
  }
  try {
    const result = await register.backend.mutation(api.register.decide, {
      changeId: changeId as Id<"register_changes">,
      decision: body.decision,
      ...(typeof body.comment === "string" ? { comment: body.comment } : {}),
    })
    return Response.json(result)
  } catch (error) {
    return errorResponse(error)
  }
}
