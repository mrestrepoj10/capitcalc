// The tracking rules over the committed feeds reproduce every status the model states for its
// materials and purchase orders, and the UC4 stories' facts. The rules never read those statuses.
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

import { modelDir, repoRoot } from "./load.ts"
import { deriveMaterials, exposureCounts, orderStatus, RISK_RULES } from "./materials.ts"
import type { Procurement } from "./model.ts"
import { FEED_FILES, MILESTONE_KEYS, type Feeds } from "./seed.ts"

const dir = join(repoRoot, "packages/seed/data/feeds")
const feeds = Object.fromEntries(
  Object.entries(FEED_FILES).map(([key, file]) => [
    key,
    readFileSync(join(dir, `${file}.jsonl`), "utf8")
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l)),
  ])
) as unknown as Feeds
const statuses = deriveMaterials(feeds)

const modelFile = join(modelDir, "out/procurement.json")
const model = existsSync(modelFile) ? (JSON.parse(readFileSync(modelFile, "utf8")).records as Procurement) : null
const stories = existsSync(join(modelDir, "out/demo-stories.json"))
  ? (JSON.parse(readFileSync(join(modelDir, "out/demo-stories.json"), "utf8")).records as Array<{ use_case: string; tag?: string; checks: Array<Record<string, unknown>> }>)
  : []

describe("tracking rules", () => {
  it("state their thresholds and order", () => {
    expect(RISK_RULES.map((r) => r.status)).toEqual(["Unknown", "Delivered", "On hold", "Late for required-on-site", "At risk", "Late against plan", "On track"])
    expect(RISK_RULES.find((r) => r.status === "At risk")!.when).toContain("14 days")
  })

  it.skipIf(!model)("reproduce every material status the model states", () => {
    const byId = new Map(model!.materials.map((m) => [m.material_id, m]))
    const bad: string[] = []
    for (const s of statuses) {
      const m = byId.get(s.materialId)!
      const want = {
        stage: m.stage,
        risk: m.risk_status,
        reason: m.risk_reason,
        record: m.record_status,
        clearance: m.document_clearance,
        requirements: m.outstanding_requirements,
        inspection: m.inspection_status,
        action: m.outstanding_vendor_action,
        late: m.days_late_to_required_on_site,
        forecast: m.forecast_on_site,
        need: m.need_date_current,
        ncrs: m.ncrs,
        milestones: Object.fromEntries(MILESTONE_KEYS.map((k) => [k, m.states[k].status])),
      }
      const got = {
        stage: s.stage,
        risk: s.risk.status,
        reason: s.risk.reason,
        record: s.record.status,
        clearance: s.clearance.status,
        requirements: s.clearance.requirements,
        inspection: s.inspection.status,
        action: s.inspection.outstandingVendorAction,
        late: s.daysLateToRequiredOnSite,
        forecast: s.forecastOnSite,
        need: s.needDate,
        ncrs: s.ncrs,
        milestones: s.milestones,
      }
      if (JSON.stringify(got) !== JSON.stringify(want)) bad.push(`${s.materialId} ${s.tag}: ${JSON.stringify(got)} != ${JSON.stringify(want)}`)
    }
    expect(bad.slice(0, 3)).toEqual([])
    expect(statuses).toHaveLength(model!.materials.length)
  })

  it.skipIf(!model)("reproduce every purchase order's stage and lateness", () => {
    for (const o of feeds.orders) {
      const m = model!.purchase_orders.find((p) => p.po_number === o.po)!
      expect(orderStatus(o), o.po).toMatchObject({ stage: m.stage, daysLate: m.days_late })
    }
  })

  it.skipIf(!model)("count as late or at risk exactly the model's at-risk list", () => {
    const exposed = statuses.filter((s) => s.risk.exposure).map((s) => s.tag)
    expect(exposed.sort()).toEqual(model!.at_risk.map((a) => a.tag).sort())
    expect(exposureCounts(statuses)).toEqual({ late: 26, atRisk: 2 })
  })

  it.skipIf(!stories.length)("agree with the UC4 stories' recorded facts", () => {
    let checked = 0
    for (const story of stories.filter((s) => s.use_case === "UC4")) {
      const s = statuses.find((x) => x.tag === story.tag)!
      const check = story.checks.find((c) => c.check === "record" && (c.path as string[])[0] === "materials")!
      const expect_ = check.expect as Record<string, unknown>
      expect(s.po).toBe(expect_.po_number)
      expect(s.stage).toBe(expect_.stage)
      expect(s.risk.status).toBe(expect_.risk_status)
      expect(s.clearance.status).toBe(expect_.document_clearance)
      expect(s.inspection.status).toBe(expect_.inspection_status)
      expect(s.daysLateToRequiredOnSite).toBe(expect_.days_late_to_required_on_site)
      for (const k of MILESTONE_KEYS) expect(s.milestones[k], `${story.tag} ${k}`).toBe(expect_[`states.${k}.status`])
      checked++
    }
    expect(checked).toBe(2)
  })
})
