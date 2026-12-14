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

  it("UC4 B: the replacement pump motor is on hold at vendor inspection, with the vendor action, the open NCR and the change-out at risk", () => {
    const m = built.materials.find((x) => x.tag === "SCS-PM-2101R")!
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
    expect(m.inspection).toMatchObject({ id: "IRN-4500056-1", status: "Hold" })
    expect(m.inspection.outstandingVendorAction).toMatch(
      /repeat the stator insulation resistance and polarisation index test/
    )
    expect(m.requirements.map((r) => r.id)).toEqual([
      "JIC-SMV-VDB-2103",
      "IRN-4500056-1",
      "NCR-4500056-001",
    ])
    expect([
      m.po,
      m.stage,
      m.requiredOnSite,
      m.forecastOnSite,
      m.daysLate,
      m.installation,
      m.shipment,
    ]).toEqual([
      "PO-4500056",
      "In fabrication",
      "2027-01-04",
      "2027-02-05",
      32,
      "2103-I01",
      "SHP-4500056-1",
    ])
  })

  it("UC4: the tie-in PLET stays held", () => {
    const m = built.materials.find((x) => x.tag === "TIE-PLET-4162")!
    expect(m.risk).toMatchObject({ status: "On hold", exposure: "at-risk" })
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
