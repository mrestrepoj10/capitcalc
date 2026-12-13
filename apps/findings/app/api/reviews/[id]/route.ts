import { api } from "@capitcalc/backend/api"
import type { Id } from "@capitcalc/backend/model"

import { findings, json, withWrite } from "@/lib/backend"

/** Approve or reject a proposal. The backend refuses a reviewer, and an approver deciding their own. */
export async function POST(request: Request, { params }: RouteContext<"/api/reviews/[id]">) {
  const { id } = await params
  return withWrite(async () => {
    const body = (await request.json().catch(() => null)) as { decision?: unknown; comment?: unknown } | null
    if (body?.decision !== "approve" && body?.decision !== "reject") return json({ error: "decision must be approve or reject" }, 400)
    const result = await findings.backend.mutation(api.findings.decide, {
      reviewId: id as Id<"findings_reviews">,
      decision: body.decision,
      ...(typeof body.comment === "string" ? { comment: body.comment } : {}),
    })
    return json(result)
  })
}
