#!/usr/bin/env node
// Builds data/twin.json, what the twin's server serves about tags, from the JIC model's
// out/ files at the commit the seed was built from (packages/seed/data/meta.json), so the twin
// tells the tag story every other panel tells. The APS model is the compact layout's translation
// recorded at that commit (out/compact/aps), with the compact layout's viewpoints: structures at
// true size, the distances between them and the water depth shortened. Its GlobalIds, tags and
// property sets are the true-scale model's, so every join holds. Reads through `git show`, so a
// newer working tree in jic-model never leaks into the twin. A P&ID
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
import { finishOf, installsWorkPack, startOf } from "@capitcalc/seed/xer"

const MODEL_REPO = process.env.JIC_MODEL_REPO ?? "/home/exedev/projects/chevron-rfp/jic-model"
const here = dirname(fileURLToPath(import.meta.url))
/** The layout the viewer shows: out/<LAYOUT>/ holds its translation record and viewpoints. */
const LAYOUT = "compact"
const COMMIT = JSON.parse(readFileSync(join(here, "../../../packages/seed/data/meta.json"), "utf8")).model.commit.slice(0, 7)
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
const viewpoints = read(`${LAYOUT}/viewpoints.json`).records
const schedule = read("schedule.json")
const translation = read(`${LAYOUT}/aps/translation.json`)
// Said in the viewer's chrome, shortened from the layout's own caveat, which must still say it.
const LAYOUT_LABEL = { name: "Compact layout", note: "structures true size, distances between them and water depth not to scale" }
const caveat = viewpoints.find((v) => v.id === "field-overview")?.description ?? ""
if (!/true size/.test(caveat) || !/distances between them and the water depth are not to scale/.test(caveat))
  throw new Error(`the ${LAYOUT} layout's whole-model view no longer states its scale caveat: ${caveat}`)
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

// RFP 3.2 step 3: the card names a tag's check sheets by type and opens them in the iPIMS CMS.
// Only the counts, which completing a sheet never changes; their status is the CMS's to show.
const checksheetsByTag = new Map()
for (const c of readFileSync(join(here, "../../../packages/seed/data/cms/cms_checksheets.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l))) {
  const counts = checksheetsByTag.get(c.tag) ?? { A: 0, B: 0 }
  counts[c.type] = (counts[c.type] ?? 0) + 1
  checksheetsByTag.set(c.tag, counts)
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
    checksheets: checksheetsByTag.get(r.tag) ?? null,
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
    translatedAt: execFileSync("git", ["-C", MODEL_REPO, "log", "-1", "--format=%cI", COMMIT, "--", `out/${LAYOUT}/aps/translation.json`], { encoding: "utf8" }).trim(),
    files: hashes,
    layout: LAYOUT_LABEL,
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
const seedCommit = COMMIT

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
    source: `iPIMS CMS, model version ${seedCommit}`,
    // The seed's stage colours, the CMS's own swatches (packages/seed/src/cms.ts).
    statuses: statuses.map((s) => ({ key: s.stage, label: s.stage, colour: s.colour, meaning: s.meaning, source: s.sourceRule })),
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
const EXPOSURE_COLOUR = { late: "#ff4d5e", "at-risk": "#ffb02e", unknown: "#eceef0" }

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
  const groups = new Map()
  for (const s of deriveMaterials(feeds)) {
    // Unknown is the tracking panel's own count (rule M-01 and no forecast): records missing or
    // contradicting each other, never folded into on plan (RFP 3.5).
    const key = s.risk.exposure ?? (s.risk.status === "Unknown" ? "unknown" : null)
    if (!key) continue
    byTag[s.tag] = key
    const code = s.subsystem.split(" ")[0]
    if (!facts.get(s.materialId).hasModelObject) (unmodelled[code] ??= []).push(s.tag)
    // The scene labels what is flagged by sub-system, where its material is installed; each tag keeps
    // the tracking panel's own status, shortened ("on hold" is at risk, but says why).
    const group = groups.get(code) ?? groups.set(code, { id: code, name: s.subsystem.slice(code.length + 1), tags: [] }).get(code)
    group.tags.push({ tag: s.tag, status: key, word: s.risk.status === "Late for required-on-site" ? "late" : s.risk.status.toLowerCase(), description: facts.get(s.materialId).description })
  }
  // Sub-systems of one system that flag one and the same status read as one label, named by the
  // system: at the field's scale they stand together, and the tracking panel lists each line.
  const systemOf = new Map(seedRows("cms/cms_subsystems.jsonl").map((s) => [s.subsystem, s.system]))
  const sameWord = (g) => new Set(g.tags.map((t) => t.word)).size === 1
  for (const [system, members] of Map.groupBy([...groups.values()].filter(sameWord), (g) => `${systemOf.get(g.id)}|${g.tags[0].word}`)) {
    if (members.length < 2) continue
    const name = system.split("|")[0]
    const code = name.split(" ")[0]
    for (const g of members) groups.delete(g.id)
    groups.set(code, { id: code, name: name.slice(code.length + 1), tags: members.flatMap((g) => g.tags) })
  }
  // Worst first, by the legend's order: a group's tags, then the groups (more tags first among equals).
  const rank = (key) => ["late", "at-risk", "unknown"].indexOf(key)
  for (const g of groups.values()) g.tags.sort((a, b) => rank(a.status) - rank(b.status))
  const sorted = [...groups.values()].sort((a, b) => rank(a.tags[0].status) - rank(b.tags[0].status) || b.tags.length - a.tags.length)
  const rules = (exposure) => RISK_RULES.filter((r) => r.exposure === exposure)
  return {
    id: "materials",
    source: `tracking rules over the procurement feed as of ${asOf}`,
    statuses: [
      ...["late", "at-risk"].map((key) => ({
        key,
        label: key === "late" ? "Late for need date" : "At risk",
        colour: EXPOSURE_COLOUR[key],
        meaning: rules(key).map((r) => `${r.status}: ${r.when}`).join("; "),
        source: rules(key).map((r) => r.id).join(", "),
      })),
      {
        key: "unknown",
        label: "Unknown",
        colour: EXPOSURE_COLOUR.unknown,
        meaning: `${RISK_RULES.find((r) => r.status === "Unknown").when}, or no forecast arrival is reported`,
        source: RISK_RULES.filter((r) => r.status === "Unknown").map((r) => r.id).join(", "),
      },
    ],
    noStatus: { label: "On plan or not tracked", meaning: "Delivered, on track or behind plan with float to spare, or no material line in the procurement feed" },
    bySubsystem: {},
    byTag,
    unmodelled,
    groups: sorted,
  }
}

/**
 * How the model draws an installation activity's state at a date, so the 4D view reads as a
 * construction sequence (RFP 3.3 step 2, objects appearing by their activities): complete is the
 * object's own material (it has appeared), not started a ghost (not there yet), in progress a
 * violet, late against the baseline a red over either. Violet and red are apart from each other
 * and from the selection blue under protanopia and deuteranopia (validator run in
 * docs/evidence/twin/palette-4d.txt). Warm in-progress hues fail against the steel's yellow.
 */
const STATE_PAINT = { "not-started": { look: "ghost" }, "in-progress": { colour: "#c48cf2" }, complete: { look: "own" }, late: { colour: "#e0261c" } }
const STATE_LABEL = { "not-started": "Not started", "in-progress": "In progress", complete: "Complete", late: "Late against baseline" }

/**
 * UC2 (RFP 3.3): the state at a date of the activity that installs each element's work pack, in
 * the baseline, the current schedule or scenario S1, all read from the seed's Primavera exports.
 * The 4D view does no scheduling; it only reads dates. Conflicts and temporary works come from
 * the model's schedule.json, marked derived and demonstration assumptions as the model marks them.
 */
function buildSchedule() {
  const activities = seedRows("schedule/schedule_activities.jsonl")
  const versions = seedRows("schedule/schedule_versions.jsonl")
  const projects = seedRows("schedule/schedule_projects.jsonl")
  const registerObjects = seedRows("register/register_objects.jsonl")
  const current = projects.find((p) => p.version === "current")
  const dates = {}
  for (const a of activities) dates[a.activityId] = { current: [startOf(a), finishOf(a)] }
  for (const v of versions) {
    if (!dates[v.activityId]) throw new Error(`schedule version ${v.version} has an activity the current schedule does not: ${v.activityId}`)
    dates[v.activityId][v.version] = [v.start, v.finish]
  }
  const KEYS = ["baseline", "current", "S1"]
  const byId = {}
  const installation = {}
  for (const a of activities) {
    for (const k of KEYS) if (!dates[a.activityId][k]) throw new Error(`${a.activityId} has no ${k} dates`)
    const scope = a.link.scope
    if (!["work_pack", "subsystem", "project"].includes(scope)) throw new Error(`${a.activityId} has a link scope the 4D view does not know: ${scope}`)
    byId[a.activityId] = {
      name: a.name,
      scope,
      workPack: scope === "work_pack" ? a.workPack : null,
      subsystem: a.link.subsystem ? a.link.subsystem.split(" ")[0] : null,
      critical: a.critical,
      dates: Object.fromEntries(KEYS.map((k) => [k, dates[a.activityId][k]])),
    }
    if (installsWorkPack(a)) {
      if (installation[a.workPack]) throw new Error(`work pack ${a.workPack} has two installation activities`)
      installation[a.workPack] = a.activityId
    }
  }
  // A register tag with no model object takes the installation activity whose link names it.
  const unmodelled = {}
  const named = new Map(activities.filter(installsWorkPack).flatMap((a) => a.link.tags.map((t) => [t, a.activityId])))
  for (const o of registerObjects) if (o.modelStatus === "no_model_object" && named.has(o.tag)) unmodelled[o.tag] = named.get(o.tag)
  const all = Object.values(byId).flatMap((a) => KEYS.flatMap((k) => a.dates[k]))
  const records = schedule.records
  return {
    id: "schedule",
    source: `Primavera ${current.shortName}, data date ${current.dataDate}; model version ${seedCommit}`,
    statuses: Object.entries(STATE_LABEL).map(([key, label]) => ({
      key,
      label,
      ...STATE_PAINT[key],
      meaning: {
        "not-started": "The installation activity of the object's work pack has not started by the date",
        "in-progress": "Its installation activity has started by the date and not finished",
        complete: "Its installation activity has finished by the date",
        late: "In the shown version its installation activity is less advanced at the date than in the baseline",
      }[key],
      source: key === "late" ? "the version's start and finish against the baseline's at the date" : "the shown version's start and finish (current: actual, else remaining, else planned)",
    })),
    bySubsystem: {},
    byTag: {},
    unmodelled: {},
    noStatus: { label: "No installation activity", meaning: "No installation activity in the schedule installs this object's work pack (a survey installs nothing)", look: "own" },
    timeline: {
      dataDate: current.dataDate,
      range: { from: all.reduce((m, d) => (d < m ? d : m)), to: all.reduce((m, d) => (d > m ? d : m)) },
      versions: KEYS.map((key) => {
        const p = projects.find((x) => x.version === key)
        return { key, label: key === "S1" ? "S1" : key === "baseline" ? "Baseline" : "Current", source: p.shortName, title: p.title, basis: p.basis }
      }),
      activities: byId,
      installation,
      unmodelled,
      lookAhead: records.look_ahead.map((l) => ({ name: l.name, days: l.days, from: l.from, to: l.to })),
      conflicts: records.conflicts.map((c) => ({
        id: c.id,
        kind: c.kind,
        // The model writes "of 1 other sub-systems"; the count decides the noun.
        description: c.description.replace(/\b1 other sub-systems\b/, "1 other sub-system"),
        from: c.from,
        to: c.to,
        activities: c.activities,
        subsystems: c.subsystems.map((x) => x.split(" ")[0]),
        vessel: c.vessel ?? null,
        workAreas: c.work_areas ?? [],
        source: c.source,
        resolvedBy: c.resolved_by_scenario ?? null,
        temporaryWorks: c.temporary_works ?? [],
      })),
      temporaryWorks: Object.fromEntries(
        records.temporary_works.map((w) => {
          if (w.modelled) throw new Error(`${w.id} is modelled: the 4D view names temporary works only as demonstration assumptions`)
          return [w.id, { id: w.id, name: w.name, kind: w.kind, activities: w.activities, from: w.from, to: w.to, basis: w.basis, note: w.note ?? "" }]
        })
      ),
      derivedFrom: schedule.source,
    },
  }
}

const overlays = { completion: buildCompletion(), materials: buildMaterials(), schedule: buildSchedule() }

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
  for (const [id, o] of Object.entries(overlays))
    console.log(
      o.timeline
        ? `wrote data/overlays/${id}.json: ${o.statuses.length} statuses, ${Object.keys(o.timeline.activities).length} activities, ${Object.keys(o.timeline.installation).length} installation, ${Object.keys(o.timeline.unmodelled).length} tags without a model object, ${o.timeline.conflicts.length} conflicts`
        : `wrote data/overlays/${id}.json: ${o.statuses.length} statuses, ${Object.keys(o.bySubsystem).length} sub-systems, ${Object.keys(o.byTag).length} tag overrides`
    )
}
