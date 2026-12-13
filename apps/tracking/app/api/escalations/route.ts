import { api } from "@capitcalc/backend/api"
import { errorResponse } from "@capitcalc/backend/server"

import { json, tracking, withWrite } from "@/lib/backend"
import { materialDetail } from "@/lib/data"
import { STAKEHOLDERS } from "@/lib/mitigations"

/** Every escalation: what was raised for which material, and what was agreed. */
export async function GET() {
  try {
    return json(await tracking.backend.query(api.tracking.escalations, {}))
  } catch (error) {
    return errorResponse(error)
  }
}

/**
 * Escalate a late or at-risk material to procurement, expediting and engineering (RFP 3.5 step 5).
 * The constraint, the dates and the installation activity come from the derived status on this
 * server, never from the browser; who may escalate is the backend's decision.
 */
export async function POST(request: Request) {
  return withWrite(async () => {
    const body = (await request.json().catch(() => null)) as {
      materialId?: unknown
      comment?: unknown
    } | null
    const m =
      typeof body?.materialId === "string"
        ? materialDetail(body.materialId)
        : null
    if (!m)
      return json({ error: "no such material in the procurement feed" }, 404)
    if (!m.risk.exposure)
      return json(
        {
          error: `${m.tag} is ${m.risk.status.toLowerCase()}; only a late or at-risk material is escalated`,
        },
        400
      )
    const result = await tracking.backend.mutation(api.tracking.escalate, {
      materialId: m.materialId,
      tag: m.tag,
      po: m.po,
      subsystem: m.subsystem,
      riskStatus: m.risk.status,
      constraint:
        m.inspection.outstandingVendorAction ?? m.risk.reason ?? m.risk.status,
      requiredOnSite: m.requiredOnSite,
      forecastOnSite: m.forecastOnSite,
      daysLate: m.daysLate,
      activity: m.installation?.activityId ?? "",
      activityName: m.installation?.name ?? "",
      stakeholders: [...STAKEHOLDERS],
      ...(typeof body?.comment === "string" ? { comment: body.comment } : {}),
    })
    return json(result)
  })
}
