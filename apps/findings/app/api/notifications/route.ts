import { api } from "@capitcalc/backend/api"

import { findings, json, withSession, withWrite } from "@/lib/backend"
import { findFinding, latest, ownerOf, storedRuns } from "@/lib/data"
import { subjectOf, type Notification } from "@/lib/types"

const REQUEST = "Correct the SmartPlant P&ID database and re-evaluate the associated process models"

/** Every notification sent, each with the first later run that resolved its finding with a new P&ID version. */
export async function GET() {
  return withSession(async () => {
    const [rows, stored] = await Promise.all([findings.backend.query(api.findings.notifications, {}), storedRuns()])
    const { log } = latest(stored).view
    return json(
      rows.map((n): Notification => {
        const run = log.find((r) => Date.parse(r.started) > n.at && r.resolved.some((f) => subjectOf(f.findingId) === subjectOf(n.findingId) && f.by.some((b) => b.system === "pid")))
        return { ...n, corrected: run ? { run: run.number, version: run.sourceVersions["P&ID database"]! } : null }
      })
    )
  })
}

/**
 * Notify the engineering company that owns the P&ID database of a discrepancy (RFP 3.4 step 6):
 * the tag, the validated value and its unit, and the deliverable revision it comes from. The
 * content comes from the latest run and the finding's approved review on this server, never from
 * the browser; who may notify is the backend's decision.
 */
export async function POST(request: Request) {
  return withWrite(async () => {
    const body = (await request.json().catch(() => null)) as { findingId?: unknown } | null
    const [stored, reviews] = await Promise.all([storedRuns(), findings.backend.query(api.findings.reviews, {})])
    const { view } = latest(stored)
    const finding = typeof body?.findingId === "string" ? findFinding(view, body.findingId) : undefined
    if (!finding?.attribute) return json({ error: "no such finding about an attribute in this run" }, 404)
    const review = reviews.find((r) => subjectOf(r.findingId) === subjectOf(finding.id) && r.status === "approved")
    if (!review || !review.record || !review.revision) return json({ error: "validate a value from a deliverable revision first" }, 409)
    const pid = finding.sources.find((s) => s.system === "pid")
    if (!pid?.record || pid.value === review.value) return json({ error: "the P&ID holds no value that differs from the validated one" }, 409)
    const result = await findings.backend.mutation(api.findings.notify, {
      findingId: finding.id,
      tag: finding.tag,
      attribute: finding.attribute.key,
      label: finding.attribute.label,
      unit: finding.attribute.unit,
      value: review.value,
      basis: { document: review.record, revision: review.revision },
      pid: { drawing: pid.record, revision: pid.revision, value: pid.value },
      to: ownerOf(pid.record),
      request: REQUEST,
    })
    return json(result)
  })
}
