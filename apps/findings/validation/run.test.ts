// The validation run scored against the JIC model's answer key (planted-defects.json, which the
// run never reads), the UC3 story, and the committed data being what the run writes.
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

import type { TagValues } from "../lib/types.ts"
import { gunzipSync } from "node:zlib"

import { loadAnswerKey, loadInputs, modelAvailable, repoRoot, serializeInputs } from "./inputs.ts"
import { runValidation } from "./run.ts"

// Without the JIC model's repository (set JIC_MODEL_REPO) the run cannot be repeated, so nothing here can be checked.
const available = modelAvailable()
const inputs = available ? loadInputs() : (null as never)
const { run, tags } = available ? runValidation(inputs) : ({} as ReturnType<typeof runValidation>)
const findings = available ? run.findings : []

describe.skipIf(!available)("the committed data", () => {
  it("is what the run writes (rerun: pnpm --filter capitcalc-findings data:build)", () => {
    const committed = (file: string) => readFileSync(join(repoRoot, "apps/findings/data", file), "utf8")
    expect(committed("run.json")).toBe(JSON.stringify(run) + "\n")
    expect(committed("tags.json")).toBe(JSON.stringify(tags) + "\n")
    expect(gunzipSync(readFileSync(join(repoRoot, "apps/findings/data/inputs.json.gz"))).toString("utf8")).toBe(serializeInputs(inputs) + "\n")
  })
})

describe.skipIf(!available)("UC3 story: SCS-P-2101B discharge pressure", () => {
  const f = findings.find((x) => x.tag === "SCS-P-2101B" && x.attribute?.key === "discharge_pressure_barg")!

  it("is a confirmed R-04 discrepancy with all three source values, their revisions and the PO", () => {
    expect(f).toMatchObject({ rule: "R-04", kind: "blank_and_conflict", group: "confirmed", po: "PO-4500008", proposable: true })
    expect(f.sources.map((s) => [s.system, s.record, s.revision, s.value])).toEqual([
      ["register", "OBJ-101327", "export 2026-12-13", null],
      ["datasheet", "JIC-SCS-ME-DS-P2101B", "C3", 125],
      ["pid", "JIC-SCS-PR-PID-2102", "C3", 110],
    ])
  })

  it("carries the class library's requirement and its deliverable of record, without picking a value", () => {
    expect(f.attribute).toMatchObject({ property: "DischargePressure_barg", unit: "barg", required: true, critical: true, authority: { source: "datasheet" } })
    expect(f.sources.every((s) => s.differs)).toBe(true)
  })
})

describe.skipIf(!available)("scored against the answer key", () => {
  // Every planted UC0 and UC3 case raised by a data-quality rule (R-01 to R-10).
  const key = (available ? loadAnswerKey() : []).filter((d) => d.rule?.startsWith("R-") && (d.use_case === "UC3" || d.use_case === "UC0"))
  const unchecked = new Set(available ? run.run.rules.flatMap((r) => r.unchecked) : [])
  const property = (d: (typeof key)[number]) => d.attribute
  const matchOf = (d: (typeof key)[number]) =>
    findings.find((f) => f.kind === d.type && (f.tag === d.tag || f.summary.includes(`'${d.tag}'`)) && (!property(d) || f.attribute?.property === property(d)))

  it("finds every planted case of every kind it checks", () => {
    const missed = key.filter((d) => !unchecked.has(d.type) && !matchOf(d)).map((d) => `${d.id} ${d.type} ${d.tag}`)
    expect(missed).toEqual([])
  })

  it("raises nothing the answer key does not plant", () => {
    const planted = new Set(key.map(matchOf).filter(Boolean).map((f) => f!.id))
    expect(findings.filter((f) => !planted.has(f.id)).map((f) => f.id)).toEqual([])
  })

  it("names what it cannot check: the model's assembly tree is not among its inputs", () => {
    expect([...unchecked]).toEqual(["parent_mismatch"])
    expect(key.filter((d) => unchecked.has(d.type)).length).toBe(2)
  })
})

describe.skipIf(!available)("dashboards", () => {
  it("count every required attribute of every register record once per grouping", () => {
    const required = inputs.objects.reduce((n, o) => n + o.attributes.filter((a) => a.required).length, 0)
    for (const rows of Object.values(run.dashboards.completeness)) {
      expect(rows.reduce((n, r) => n + r.required, 0)).toBe(required)
      expect(rows.reduce((n, r) => n + r.records, 0)).toBe(inputs.objects.length)
      for (const r of rows) expect(r.filled + r.notApplicable + r.blank).toBe(r.required)
    }
  })

  it("count findings by rule as the findings list does", () => {
    for (const r of run.dashboards.byRule) {
      const total = r.confirmed + r.gap + r.uncertain + r.not_assessable + r.cleared
      expect(total).toBe(findings.filter((f) => f.rule === r.rule).length)
    }
    expect(run.dashboards.byRule.reduce((n, r) => n + r.confirmed + r.gap + r.uncertain + r.not_assessable + r.cleared, 0)).toBe(findings.length)
  })
})

describe.skipIf(!available)("provenance", () => {
  it("marks a vendor feed value PROVIDED and an OCR value INFERRED at its own confidence", () => {
    const pump = tags["SCS-P-2101B"] as TagValues
    expect(pump.datasheet?.extraction).toMatchObject({ kind: "provided", method: "Structured vendor data feed", confidence: 1 })
    const ocr = findings.find((f) => f.kind === "extraction_uncertain" && f.tag === "MOR-HL-8510A")!
    expect(ocr.sources.find((s) => s.system === "datasheet")!.provenance).toMatchObject({ kind: "inferred", method: "OCR of the datasheet PDF", confidence: 0.58 })
  })

  it("serves every register tag", () => {
    expect(Object.keys(tags).length).toBe(new Set(inputs.objects.map((o) => o.tag)).size)
  })
})
