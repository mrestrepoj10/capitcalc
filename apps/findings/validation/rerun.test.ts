// The UC3 story's re-run (RFP 3.4 step 7): the register takes the datasheet's 125 barg through its
// approval, the engineering company's drop 2 corrects the P&ID, and the re-run reads both.
import { describe, expect, it } from "vitest"

import type { SourceChanges } from "../lib/types.ts"
import { loadInputs, modelAvailable } from "./inputs.ts"
import { changedRecords, compareRuns, withChanges } from "./rerun.ts"
import { runValidation } from "./run.ts"

const available = modelAvailable()
const STORY = "R-04/SCS-P-2101B/discharge_pressure_barg"

describe.skipIf(!available)("re-run after the source corrections", () => {
  const inputs = loadInputs()
  const seed = runValidation(inputs).run
  const register = { version: "export 2026-12-13 + 1 approved change", values: [{ objectId: "OBJ-101327", key: "discharge_pressure_barg", value: 125 }] }
  const unchangedPid = { version: "export 2026-12-13", values: [] }
  const both: SourceChanges = { register, pid: { version: "drop 2", values: [{ tag: "SCS-P-2101B", key: "discharge_pressure_barg", value: 125 }] } }
  const rerun = (changes: SourceChanges, prev = seed, prevChanges: SourceChanges | null = null) => {
    const next = runValidation(withChanges(inputs, changes, "2026-12-14T10:41:00.000Z"))
    const records = changedRecords(prevChanges, changes)
    return { next, ...compareRuns(prev, next, { register: { version: changes.register.version, records: records.register }, pid: { version: changes.pid.version, records: records.pid } }) }
  }

  it("with the register corrected only, the discrepancy stays open: the P&ID still differs", () => {
    const { next, resolved, raised } = rerun({ register, pid: unchangedPid })
    expect(resolved).toEqual([])
    expect(raised).toEqual([])
    const f = next.run.findings.find((x) => x.tag === "SCS-P-2101B" && x.attribute?.key === "discharge_pressure_barg")!
    expect(f).toMatchObject({ rule: "R-03", kind: "value_conflict" })
    expect(f.sources.map((s) => [s.system, s.value, s.differs])).toEqual([
      ["register", 125, false],
      ["datasheet", 125, false],
      ["pid", 110, true],
    ])
  })

  it("with the P&ID corrected too, the finding is resolved with its values before and after and the versions that resolved it", () => {
    const { next, resolved, raised } = rerun(both)
    expect(raised).toEqual([])
    expect(resolved).toEqual([
      {
        findingId: STORY,
        tag: "SCS-P-2101B",
        title: "Blank, and sources conflict",
        label: "Discharge pressure",
        unit: "barg",
        before: [
          { system: "register", record: "OBJ-101327", revision: "export 2026-12-13", value: null },
          { system: "datasheet", record: "JIC-SCS-ME-DS-P2101B", revision: "C3", value: 125 },
          { system: "pid", record: "JIC-SCS-PR-PID-2102", revision: "C3", value: 110 },
        ],
        after: [
          { system: "register", record: "OBJ-101327", revision: "export 2026-12-13 + 1 approved change", value: 125 },
          { system: "datasheet", record: "JIC-SCS-ME-DS-P2101B", revision: "C3", value: 125 },
          { system: "pid", record: "JIC-SCS-PR-PID-2102", revision: "C3", value: 125 },
        ],
        by: [
          { system: "register", version: "export 2026-12-13 + 1 approved change" },
          { system: "pid", version: "drop 2" },
        ],
      },
    ])
    expect(next.run.findings.length).toBe(seed.findings.length - 1)
    expect(next.run.run).toMatchObject({ started: "2026-12-14T10:41:00.000Z", sourceVersions: { "Asset register": register.version, "P&ID database": "drop 2", DMS: "index 2026-12-13" } })
  })

  it("leaves every other finding as it was, the pump's rated power conflict included", () => {
    const { next } = rerun(both)
    const strip = (f: (typeof seed.findings)[number]) => ({ ...f, sources: f.sources.map((s) => ({ ...s, revision: s.system === "register" ? null : s.revision })) })
    expect(next.run.findings.map(strip)).toEqual(seed.findings.filter((f) => f.id !== STORY).map(strip))
    expect(next.run.findings.some((f) => f.id === "R-02/SCS-P-2101B/rated_power_kw")).toBe(true)
  })

  it("names only the source that changed since the run before", () => {
    const after = rerun({ register, pid: unchangedPid })
    const { resolved } = rerun(both, after.next.run, { register, pid: unchangedPid })
    expect(resolved.map((r) => [r.findingId, r.by.map((b) => b.system)])).toEqual([["R-03/SCS-P-2101B/discharge_pressure_barg", ["pid"]]])
  })
})
