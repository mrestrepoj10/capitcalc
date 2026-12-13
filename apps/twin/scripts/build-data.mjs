#!/usr/bin/env node
// Builds data/twin.json, what the twin's server serves about tags, from the JIC model's
// out/ files at the commit the APS model was translated from (MODEL.md). Reads through
// `git show`, so a newer working tree in jic-model never leaks into the twin. A P&ID
// zone locator comes from the committed seed's backbone, where the P&ID generator placed
// the tag; the tag list's own sheet and grid are placeholders and never shown.
//
//   node scripts/build-data.mjs             write data/twin.json
//   node scripts/build-data.mjs --check     exit 1 if data/twin.json is not what it would write
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { FEED_FILES } from "@capitcalc/seed"
import { deriveMaterials, RISK_RULES } from "@capitcalc/seed/materials"

const MODEL_REPO = process.env.JIC_MODEL_REPO ?? "/home/exedev/projects/chevron-rfp/jic-model"
const COMMIT = "e27a634"
const here = dirname(fileURLToPath(import.meta.url))
const target = join(here, "../data/twin.json")

const hashes = {}
function read(file) {
  const text = execFileSync("git", ["-C", MODEL_REPO, "show", `${COMMIT}:out/${file}`], { encoding: "utf8", maxBuffer: 64 << 20 })
  hashes[file] = createHash("sha256").update(text).digest("hex").slice(0, 16)
  return JSON.parse(text)
}

const register = read("asset-register.json").records
const links = read("tag-document-links.json").records.links
const documents = read("document-register.json").records
const pidTags = read("pid-tags.json").records
const ecl = read("ecl.json").records
const materials = read("procurement.json").records.materials
const tagIndex = read("tag-index.json").records.tags
const viewpoints = read("viewpoints.json").records
const translation = read("aps/translation.json")
const seedLinks = readFileSync(join(here, "../../../packages/seed/data/backbone/backbone_links.jsonl"), "utf8")
const gridByTag = new Map(
  seedLinks
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line))
    .filter((l) => l.relation === "pid" && l.grid)
    .map((l) => [l.tag, l.grid])
)

/** "DesignPressure_barg" -> "Design pressure". */
const label = (property) => {
  const words = property.split("_")[0].replace(/([a-z])([A-Z])/g, "$1 $2").split(" ")
  return [words[0], ...words.slice(1).map((w) => (/^[A-Z]+$/.test(w) ? w : w.toLowerCase()))].join(" ")
}
const UNIT = { degC: "°C" }

const LINK_TYPE = { GADrawing: "General arrangement", PID: "P&ID", VendorManual: "Vendor manual", Datasheet: "Datasheet", Isometric: "Isometric" }
// Shown in the card: given links, and derived ones confident enough to show (tag-document-links statuses).
const SHOWN = new Set(["confirmed", "inferred", "missing_in_register", "conflicting", "duplicate", "unresolved"])

const docsByNumber = new Map(documents.map((d) => [d.number, d]))
const pidByTag = new Map(pidTags.map((p) => [p.tag, p]))
const eclByClass = new Map(ecl.map((c) => [c.equipment_class, c]))
const materialByTag = new Map(materials.map((m) => [m.tag, m]))
const linksByTag = new Map()
for (const link of links) {
  if (!SHOWN.has(link.status)) continue
  if (!linksByTag.has(link.tag)) linksByTag.set(link.tag, [])
  linksByTag.get(link.tag).push(link)
}

const tags = {}
const aliases = {}
for (const r of register) {
  if (tags[r.tag]) {
    tags[r.tag].registerRecords += 1 // a duplicate record (bulk load copy) of the same tag
    continue
  }
  const pid = pidByTag.get(r.tag)
  const eclClass = eclByClass.get(r.equipment_class)
  const material = materialByTag.get(r.tag)
  const drawings = []
  if (pid) {
    drawings.push({ number: pid.drawing, kind: "P&ID", revision: pid.drawing_revision, grid: gridByTag.get(r.tag) ?? null })
    if (pid.layout_drawing) drawings.push({ number: pid.layout_drawing, kind: "Layout", revision: docsByNumber.get(pid.layout_drawing)?.revision ?? null, grid: null })
  }
  const drawn = new Set(drawings.map((d) => d.number))
  tags[r.tag] = {
    tag: r.tag,
    description: r.description,
    equipmentClass: r.equipment_class_name,
    system: r.system,
    subsystem: r.subsystem,
    parentTag: r.parent_tag,
    modelStatus: r.model_status,
    globalId: r.global_id,
    registerRecords: 1,
    pidTag: r.pid_tag,
    aliases: r.aliases.map((a) => ({ alias: a.alias, type: a.type, provenance: a.provenance })),
    critical: eclClass
      ? {
          library: eclClass.ecl_version.split(" (")[0],
          attributes: eclClass.required_attributes
            .filter((a) => a.critical)
            .map((a) => ({ key: a.key, label: label(a.property), unit: a.unit ? (UNIT[a.unit] ?? a.unit) : null, value: r.attributes[a.key] ?? null })),
        }
      : null,
    vendor: {
      name: r.vendor,
      vendorTag: r.vendor_tag,
      purchaseOrder: material ? { number: material.po_number, line: material.po_line, stage: material.stage } : null,
    },
    drawings,
    documents: (linksByTag.get(r.tag) ?? [])
      .filter((l) => !drawn.has(l.document))
      .map((l) => {
        const doc = docsByNumber.get(l.document)
        return {
          number: l.document,
          type: LINK_TYPE[l.type] ?? l.type,
          title: doc?.title ?? null,
          revision: doc?.revision ?? null,
          provenance: l.provenance,
          status: l.status,
          inDms: Boolean(doc),
        }
      }),
  }
  for (const a of r.aliases) {
    if (!aliases[a.alias]) aliases[a.alias] = []
    if (!aliases[a.alias].includes(r.tag)) aliases[a.alias].push(r.tag)
  }
}
// Tags the register does not hold: in the model or on a P&ID only (tag-index result classes).
const outside = {}
for (const t of tagIndex) if (!tags[t.tag]) outside[t.tag] = { result: t.result, system: t.system ?? null, subsystem: t.subsystem ?? null, pidDrawing: t.pid_drawing ?? null }

const data = {
  source: {
    repo: "jic-model",
    commit: COMMIT,
    urn: translation.urn,
    objectKey: translation.key,
    // The translation record was committed with the model it describes.
    translatedAt: execFileSync("git", ["-C", MODEL_REPO, "log", "-1", "--format=%cI", COMMIT], { encoding: "utf8" }).trim(),
    files: hashes,
  },
  viewpoints: viewpoints.map((v) => ({
    id: v.id,
    title: v.title,
    description: v.description,
    position: v.position,
    target: v.target,
    up: v.up,
    projection: v.projection,
    fov: v.fov_vertical_deg,
    hide: v.hide,
  })),
  tags,
  outside,
  aliases,
}

// ---- overlays (lib/overlays.ts): one builder per OVERLAYS entry, each writing data/overlays/<id>.json ----
const seedRows = (file) =>
  readFileSync(join(here, "../../../packages/seed/data", file), "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line))
const seedCommit = JSON.parse(readFileSync(join(here, "../../../packages/seed/data/meta.json"), "utf8")).model.commit.slice(0, 7)

/**
 * The model's colour for each CMS stage. The CMS's own swatches fail a colour-vision check
 * (Installed red against Ready for start-up green), Commissioning is the viewer's selection
 * blue and MC complete the steel's yellow. These keep each stage apart from the next one under
 * protanopia and deuteranopia (OKLab ΔE >= 9.5, normal vision >= 15) and every stage apart from
 * the steel and the selection blue (ΔE >= 8); the closest other pairs and the validator's run
 * are in docs/evidence/twin/palette.txt. Purple to warm until mechanical completion, cool through
 * commissioning, a calm green when ready for start-up.
 */
const STAGE_COLOUR = {
  "Not installed": "#4e3978",
  Installed: "#932fac",
  "MC in progress": "#e96f82",
  "MC complete": "#feb39a",
  "Pre-commissioning": "#17b3cc",
  Commissioning: "#7ee6ca",
  "Ready for start-up": "#36a173",
  "Conflicting records": "#ad1a50",
  "No completion records": "#eceef0",
}

/** UC1 (RFP 3.2): the iPIMS CMS stage of every sub-system, and the tags whose own records conflict or are missing. */
function buildCompletion() {
  const statuses = seedRows("cms/cms_statuses.jsonl").sort((a, b) => a.order - b.order)
  const subsystems = seedRows("cms/cms_subsystems.jsonl")
  const byTag = {}
  for (const s of subsystems) {
    for (const tag of s.recordIssues.conflicting) byTag[tag] = "Conflicting records"
    for (const tag of s.recordIssues.noRecords) byTag[tag] = "No completion records"
  }
  return {
    id: "completion",
    source: `iPIMS CMS, seed at model ${seedCommit}`,
    statuses: statuses.map((s) => {
      if (!STAGE_COLOUR[s.stage]) throw new Error(`the CMS has a stage with no model colour: ${s.stage}`)
      return { key: s.stage, label: s.stage, colour: STAGE_COLOUR[s.stage], meaning: s.meaning, source: s.sourceRule }
    }),
    bySubsystem: Object.fromEntries(subsystems.map((s) => [s.subsystem, s.stage])),
    byTag,
    unmodelled: Object.fromEntries(subsystems.filter((s) => s.tagsWithoutModel.length).map((s) => [s.subsystem, s.tagsWithoutModel])),
  }
}

/**
 * The model's colours for late and at-risk material: apart from each other, from the no-status
 * grey and from the selection blue under protanopia and deuteranopia (validator run in
 * docs/evidence/tracking/overlay-palette.txt). Red is late; amber is at risk of it.
 */
const EXPOSURE_COLOUR = { late: "#ff4d5e", "at-risk": "#ffb02e" }

/**
 * UC4 (RFP 3.5 step 1): every tag whose material is late for its need date or at risk of it, by
 * the tracking rules over the seed's feeds, the same rules the tracking panel shows.
 */
function buildMaterials() {
  const feeds = Object.fromEntries(Object.entries(FEED_FILES).map(([key, file]) => [key, seedRows(`feeds/${file}.jsonl`)]))
  const facts = new Map(feeds.materials.map((m) => [m.materialId, m]))
  const asOf = feeds.feeds.find((f) => f.feed === "procurement").asOf
  const byTag = {}
  const unmodelled = {}
  for (const s of deriveMaterials(feeds)) {
    if (!s.risk.exposure) continue
    byTag[s.tag] = s.risk.exposure
    if (!facts.get(s.materialId).hasModelObject) (unmodelled[s.subsystem.split(" ")[0]] ??= []).push(s.tag)
  }
  const rules = (exposure) => RISK_RULES.filter((r) => r.exposure === exposure)
  return {
    id: "materials",
    source: `tracking rules over the procurement feed as of ${asOf}`,
    statuses: ["late", "at-risk"].map((key) => ({
      key,
      label: key === "late" ? "Late for need date" : "At risk",
      colour: EXPOSURE_COLOUR[key],
      meaning: rules(key).map((r) => `${r.status}: ${r.when}`).join("; "),
      source: rules(key).map((r) => r.id).join(", "),
    })),
    bySubsystem: {},
    byTag,
    unmodelled,
  }
}

const overlays = { completion: buildCompletion(), materials: buildMaterials() }

// The CMS's grouping of sub-systems into systems: how a system selection is scoped.
const systems = []
for (const s of seedRows("cms/cms_subsystems.jsonl").sort((a, b) => a.subsystem.localeCompare(b.subsystem))) {
  const group = systems.find((g) => g.system === s.system) ?? (systems.push({ system: s.system, subsystems: [] }), systems.at(-1))
  group.subsystems.push({ code: s.subsystem, name: s.name })
}
data.systems = systems

const outputs = [
  [target, JSON.stringify(data) + "\n"],
  ...Object.entries(overlays).map(([id, overlay]) => [join(here, `../data/overlays/${id}.json`), JSON.stringify(overlay, null, 1) + "\n"]),
]
if (process.argv.includes("--check")) {
  const stale = outputs.filter(([file, text]) => {
    try {
      return readFileSync(file, "utf8") !== text
    } catch {
      return true
    }
  })
  if (stale.length) {
    console.error(`stale: ${stale.map(([file]) => file).join(", ")}: run pnpm --filter capitcalc-twin data:build`)
    process.exit(1)
  }
  console.log("data/twin.json and data/overlays are current")
} else {
  mkdirSync(join(here, "../data/overlays"), { recursive: true })
  for (const [file, text] of outputs) writeFileSync(file, text)
  const text = outputs[0][1]
  console.log(`wrote data/twin.json: ${Object.keys(tags).length} register tags, ${Object.keys(outside).length} outside the register, ${Object.keys(aliases).length} aliases, ${data.viewpoints.length} viewpoints, ${systems.length} systems, ${(text.length / 1e6).toFixed(2)} MB`)
  for (const [id, o] of Object.entries(overlays)) console.log(`wrote data/overlays/${id}.json: ${o.statuses.length} statuses, ${Object.keys(o.bySubsystem).length} sub-systems, ${Object.keys(o.byTag).length} tag overrides`)
}
