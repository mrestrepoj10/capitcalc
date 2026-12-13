import { api } from "@capitcalc/backend/api"
import type { Id } from "@capitcalc/backend/model"

import { json, tracking, withWrite } from "@/lib/backend"
import { MITIGATIONS } from "@/lib/mitigations"

/** Record the mitigation agreed for an escalation. The backend refuses a reviewer, and an approver on their own escalation. */
export async function POST(
  request: Request,
  { params }: RouteContext<"/api/escalations/[id]">
) {
  const { id } = await params
  return withWrite(async () => {
    const body = (await request.json().catch(() => null)) as {
      mitigation?: unknown
      comment?: unknown
    } | null
    const option = MITIGATIONS.find((m) => m.key === body?.mitigation)
    if (!option)
      return json(
        {
          error: `mitigation must be one of ${MITIGATIONS.map((m) => m.key).join(", ")}`,
        },
        400
      )
    const result = await tracking.backend.mutation(api.tracking.agree, {
      escalationId: id as Id<"tracking_escalations">,
      mitigation: option.key,
      ...(typeof body?.comment === "string" ? { comment: body.comment } : {}),
    })
    return json(result)
  })
}
