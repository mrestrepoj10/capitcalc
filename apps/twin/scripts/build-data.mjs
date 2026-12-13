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
import { readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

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

const text = JSON.stringify(data) + "\n"
if (process.argv.includes("--check")) {
  const current = readFileSync(target, "utf8")
  if (current !== text) {
    console.error("data/twin.json is stale: run pnpm --filter capitcalc-twin data:build")
    process.exit(1)
  }
  console.log("data/twin.json is current")
} else {
  writeFileSync(target, text)
  console.log(`wrote data/twin.json: ${Object.keys(tags).length} register tags, ${Object.keys(outside).length} outside the register, ${Object.keys(aliases).length} aliases, ${data.viewpoints.length} viewpoints, ${(text.length / 1e6).toFixed(2)} MB`)
}
