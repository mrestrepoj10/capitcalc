import { api } from "@capitcalc/backend/api"
import { errorResponse } from "@capitcalc/backend/server"

import { findings, json, withWrite } from "@/lib/backend"
import { findFinding, latest, storedRuns } from "@/lib/data"
import type { SourceSystem } from "@/lib/types"

/** Every review: what was proposed for which finding, and what was decided. */
export async function GET() {
  try {
    return json(await findings.backend.query(api.findings.reviews, {}))
  } catch (error) {
    return errorResponse(error)
  }
}

/**
 * Propose one source's value as a finding's validated value. The value, its record and its
 * revision come from the latest run on this server, never from the browser; who may propose is the
 * backend's decision.
 */
export async function POST(request: Request) {
  return withWrite(async () => {
    const body = (await request.json().catch(() => null)) as { findingId?: unknown; source?: unknown; comment?: unknown } | null
    const { view } = latest(await storedRuns())
    const finding = typeof body?.findingId === "string" ? findFinding(view, body.findingId) : undefined
    if (!finding) return json({ error: "no such finding in this run" }, 404)
    const source = finding.sources.find((s) => s.system === (body?.source as SourceSystem))
    if (!finding.proposable || !finding.attribute || !source || source.value === null || source.value === "N/A") {
      return json({ error: "that source holds no value to propose for this finding" }, 400)
    }
    const result = await findings.backend.mutation(api.findings.propose, {
      findingId: finding.id,
      run: view.run.started,
      tag: finding.tag,
      attribute: finding.attribute.key,
      label: finding.attribute.label,
      unit: finding.attribute.unit,
      value: source.value,
      source: source.system,
      record: source.record,
      revision: source.revision,
      ...(typeof body?.comment === "string" ? { comment: body.comment } : {}),
    })
    return json(result)
  })
}
