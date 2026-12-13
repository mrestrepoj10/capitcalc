// Checks the committed seed against the UC0 story and the model's answer key.
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

import { modelDir, repoRoot } from "./load.ts"
import type { BackboneLink, BackboneUnmatched, CmsChecksheet, CmsPunch, CmsSubsystem, DocsDocument, DocsPreview, PidDrawing, PidItem, RegisterObject } from "./seed.ts"

const data = join(repoRoot, "packages/seed/data")
const rows = <T>(app: string, table: string): T[] =>
  readFileSync(join(data, app, `${table}.jsonl`), "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as T)

const objects = rows<RegisterObject>("register", "register_objects")
const documents = rows<DocsDocument>("docs", "docs_documents")
const previews = rows<DocsPreview>("docs", "docs_previews")
const links = rows<BackboneLink>("backbone", "backbone_links")
const unmatched = rows<BackboneUnmatched>("backbone", "backbone_unmatched")

describe("UC0 story", () => {
  const pump = objects.find((o) => o.tag === "SCS-P-2101A")!

  it("the register has the pump with a blank, required discharge pressure", () => {
    const attr = pump.attributes.find((a) => a.key === "discharge_pressure_barg")
    expect(attr).toMatchObject({ label: "Discharge pressure", unit: "barg", required: true, value: null })
  })

  it("the register links the pump to its datasheet, which the DMS holds as released", () => {
    const link = pump.documents.find((d) => d.type === "Datasheet")
    expect(link?.number).toBe("JIC-SCS-ME-DS-P2101A")
    const doc = documents.find((d) => d.number === link?.number)
    expect(doc).toMatchObject({ docStatus: "Released", documentType: "Datasheet", tags: ["SCS-P-2101A"] })
  })

  it("the datasheet preview records a box for 125 barg", () => {
    const preview = previews.find((p) => p.document === "JIC-SCS-ME-DS-P2101A")!
    const field = preview.fields.find((f) => f.key === "discharge_pressure_barg")
    expect(field?.text).toBe("125")
    const page = preview.pages.find((p) => p.page === field!.page)!
    expect(field!.box.x + field!.box.width).toBeLessThanOrEqual(page.width)
    expect(field!.box.y + field!.box.height).toBeLessThanOrEqual(page.height)
    expect(existsSync(join(repoRoot, "apps/docs/previews", page.file))).toBe(true)
  })

  it("register object ids are unique although tags are not", () => {
    expect(new Set(objects.map((o) => o.objectId)).size).toBe(objects.length)
    expect(new Set(objects.map((o) => o.tag)).size).toBeLessThan(objects.length)
  })
})

describe("backbone keeps planted relationship defects visible, unrepaired", () => {
  const defectsFile = join(modelDir, "out/planted-defects.json")
  const defects = existsSync(defectsFile)
    ? (JSON.parse(readFileSync(defectsFile, "utf8")).records as Array<Record<string, unknown> & { id: string; type: string; tag: string }>)
    : []
  const of = (type: string) => defects.filter((d) => d.type === type)
  const docLinks = (tag: string) => links.filter((l): l is Extract<BackboneLink, { relation: "document" }> => l.relation === "document" && l.tag === tag)
  const aliasLinks = (tag: string) => links.filter((l): l is Extract<BackboneLink, { relation: "alias" }> => l.relation === "alias" && l.tag === tag)

  it.skipIf(!defects.length)("missing, unresolved, conflicting, duplicate and uncertain document links", () => {
    const expected: Record<string, string[]> = {
      missing_document_link: ["missing_in_register"],
      unresolved_document: ["unresolved"],
      conflicting_document_link: ["conflicting"],
      duplicate_document_link: ["duplicate"],
      uncertain_document_link: ["uncertain"],
    }
    let checked = 0
    for (const [type, statuses] of Object.entries(expected)) {
      for (const d of of(type)) {
        const link = docLinks(d.tag).find((l) => l.target === d.document)
        expect(link, `${d.id} ${d.tag} -> ${String(d.document)}`).toBeDefined()
        expect(statuses).toContain(link!.status)
        checked++
      }
    }
    // A proposed replacement stays a candidate; nothing is promoted to confirmed.
    for (const d of of("unresolved_document")) {
      const candidate = docLinks(d.tag).find((l) => l.target === d.correct_document)
      expect(candidate?.status).toBe("candidate")
      expect(candidate?.provenance).toBe("inferred")
    }
    expect(checked).toBeGreaterThan(0)
  })

  it.skipIf(!defects.length)("alias collisions are ambiguous and mismatched vendor tags are not corrected", () => {
    for (const d of of("alias_collision")) {
      const alias = aliasLinks(d.tag).find((l) => l.target === d.register_value)
      expect(alias?.status, d.id).toBe("ambiguous")
    }
    for (const d of of("alias_mismatch")) {
      expect(aliasLinks(d.tag).find((l) => l.target === d.register_value)?.provenance, d.id).toBe("provided")
      expect(aliasLinks(d.tag).some((l) => l.target === d.datasheet_value), d.id).toBe(false)
    }
  })

  it.skipIf(!defects.length)("tag text that matches no tag stays unmatched", () => {
    for (const d of of("unmatched_tag_on_document")) {
      expect(unmatched.find((u) => u.text === d.tag)?.nearestTag, d.id).toBe(d.nearest_tag)
      expect(links.some((l) => l.tag === d.tag), d.id).toBe(false)
    }
  })

  it("every inferred link says how it was found and how sure it is", () => {
    const inferred = links.filter((l) => l.provenance === "inferred")
    expect(inferred.length).toBeGreaterThan(0)
    for (const l of inferred) {
      expect(l.method ?? l.source).toBeTruthy()
      expect(l.confidence).toBeGreaterThan(0)
      expect(l.confidence).toBeLessThanOrEqual(1)
    }
  })
})

describe("P&ID database", () => {
  const items = rows<PidItem>("pid", "pid_items")
  const drawings = rows<PidDrawing>("pid", "pid_drawings")
  const value = (tag: string, key: string) => items.find((i) => i.tag === tag)?.data.find((d) => d.key === key)?.value

  it("holds the P&ID side of the planted value conflicts, not the datasheet's", () => {
    expect(value("SCS-P-2101B", "discharge_pressure_barg")).toBe(110)
    expect(value("SCS-E-3102", "design_pressure_barg")).toBe(250)
    expect(value("SCS-P-2101A", "discharge_pressure_barg")).toBe(125)
  })

  it("the pump module drawings are generated with a hotspot for every tag on them", () => {
    for (const number of ["JIC-SCS-PR-PID-2101", "JIC-SCS-PR-PID-2102"]) {
      const d = drawings.find((x) => x.number === number)!
      expect(d.sheet).not.toBeNull()
      const onDrawing = items.filter((i) => i.drawing === number).map((i) => i.tag).sort()
      expect(d.hotspots.map((h) => h.tag).sort()).toEqual(onDrawing)
      for (const h of d.hotspots) {
        expect(h.box.x).toBeGreaterThanOrEqual(0)
        expect(h.box.y).toBeGreaterThanOrEqual(0)
        expect(h.box.x + h.box.width).toBeLessThanOrEqual(d.sheet!.width)
        expect(h.box.y + h.box.height).toBeLessThanOrEqual(d.sheet!.height)
      }
      expect(existsSync(join(repoRoot, "apps/pid/drawings", d.sheet!.file))).toBe(true)
    }
  })

  it("every other drawing in the tag list is listed without a sheet", () => {
    expect(drawings.length).toBe(new Set(items.map((i) => i.drawing)).size)
    expect(drawings.filter((d) => d.sheet).map((d) => d.number)).toEqual(["JIC-SCS-PR-PID-2101", "JIC-SCS-PR-PID-2102"])
  })
})

describe("iPIMS CMS", () => {
  const checksheets = rows<CmsChecksheet>("cms", "cms_checksheets")
  const punch = rows<CmsPunch>("cms", "cms_punch")
  const subsystems = rows<CmsSubsystem>("cms", "cms_subsystems")
  const ofTag = (tag: string) => checksheets.filter((i) => i.tag === tag)

  it("SCS-P-2101A has seven complete A check sheets, four open B check sheets and no punch items", () => {
    const sheets = ofTag("SCS-P-2101A")
    expect(sheets.filter((i) => i.type === "A").map((i) => i.status)).toEqual(Array(7).fill("Complete"))
    expect(sheets.filter((i) => i.type === "B").map((i) => i.status)).toEqual(Array(4).fill("Open"))
    expect(punch.filter((p) => p.tag === "SCS-P-2101A")).toEqual([])
  })

  it("UC1: two B check sheets on pump motor SCS-PM-2101A wait for the vendor's revised procedure", () => {
    const blocked = ofTag("SCS-PM-2101A").filter((i) => i.status === "Blocked")
    expect(blocked.map((i) => i.itrId)).toEqual(["ITR-SCS-PM-2101A-B01", "ITR-SCS-PM-2101A-B02"])
    for (const i of blocked) expect(i).toMatchObject({ type: "B", awaitingDocument: "JIC-NKS-VM-2101" })
    expect(documents.some((d) => d.number === "JIC-NKS-VM-2101")).toBe(true)
    const module = subsystems.find((s) => s.subsystem === "21-01")!
    expect(module).toMatchObject({ stage: "Pre-commissioning", rfcSlipDays: 14, rfc: { planned: "2027-01-31", forecast: "2027-02-14", actual: null } })
  })

  it("every sub-system's counts agree with its records", () => {
    for (const s of subsystems) {
      const own = checksheets.filter((i) => i.subsystem === s.subsystem)
      const open = punch.filter((p) => p.subsystem === s.subsystem && p.status === "Open")
      expect(own.filter((i) => i.type === "A").length, s.subsystem).toBe(s.counts.itrATotal)
      expect(own.filter((i) => i.type === "B" && i.status === "Complete").length, s.subsystem).toBe(s.counts.itrBComplete)
      expect(open.filter((p) => p.category === "A").length, s.subsystem).toBe(s.counts.punchAOpen)
    }
  })

  it("Falkor Surface lists exactly the CMS's open and blocked check sheets for every tag it knows", () => {
    const falkor = JSON.parse(readFileSync(join(repoRoot, "apps/falkor/data/falkor.json"), "utf8")) as {
      assets: Record<string, { work: Array<{ id: string; status: string }> }>
    }
    let compared = 0
    for (const [tag, asset] of Object.entries(falkor.assets)) {
      const outstanding = ofTag(tag).filter((i) => i.status !== "Complete")
      expect(asset.work.map((w) => `${w.id}:${w.status}`).sort(), tag).toEqual(outstanding.map((i) => `${i.itrId}:${i.status}`).sort())
      compared++
    }
    expect(compared).toBeGreaterThan(2000)
  })
})
