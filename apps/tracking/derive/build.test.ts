// The committed tracking view is what the rules derive from the committed feeds, and it tells the
// UC4 stories as the model records them.
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

import type { TrackingData } from "../lib/types.ts"
import { buildTracking } from "./build.ts"
import { loadInputs, repoRoot } from "./inputs.ts"

const built = buildTracking(loadInputs())

describe("tracking view", () => {
  it("is the committed data/tracking.json", () => {
    const committed = JSON.parse(
      readFileSync(join(repoRoot, "apps/tracking/data/tracking.json"), "utf8")
    ) as TrackingData
    expect(JSON.stringify(committed)).toBe(JSON.stringify(built))
  })

  it("counts every material once, and the watch list is exactly the late, at-risk and unknown ones", () => {
    const c = built.summary.counts
    expect(Object.values(c.risk).reduce((a, b) => a + b, 0)).toBe(c.materials)
    expect(built.summary.watch).toHaveLength(c.late + c.atRisk + c.risk.Unknown)
    expect(
      built.summary.subsystems.reduce((n, s) => n + s.late + s.atRisk, 0)
    ).toBe(c.late + c.atRisk)
  })

  it("UC4 B: the tie-in PLET is on hold at vendor inspection, with the vendor action, the open NCR and the installation at risk", () => {
    const m = built.materials.find((x) => x.tag === "TIE-PLET-4162")!
    expect(m.risk).toMatchObject({
      status: "On hold",
      rule: "M-03",
      exposure: "at-risk",
    })
    expect(m.chain.map((c) => c.status)).toEqual([
      "confirmed",
      "confirmed",
      "held",
      "pending",
      "pending",
      "pending",
      "pending",
      "pending",
    ])
    expect(m.inspection.outstandingVendorAction).toMatch(
      /EN 10204 3.2 material certificate/
    )
    expect(m.requirements.map((r) => r.id)).toEqual([
      "JIC-TSS-VDB-4103",
      "IRN-4500013-1",
      "NCR-4500013-001",
    ])
    expect([
      m.requiredOnSite,
      m.forecastOnSite,
      m.daysLate,
      m.installation,
    ]).toEqual(["2027-01-11", "2027-01-19", 8, "4103-I01"])
  })

  it("UC4 A: drive C is late for its need date, shipped and in transit", () => {
    const m = built.materials.find((x) => x.tag === "FCS-VSD-6111C")!
    expect(m.risk).toMatchObject({
      status: "Late for required-on-site",
      rule: "M-04",
      exposure: "late",
    })
    expect([m.stage, m.daysLate, m.po]).toEqual(["Shipped", 74, "PO-4500023"])
  })
})
