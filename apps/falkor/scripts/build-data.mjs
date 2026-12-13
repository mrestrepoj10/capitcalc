#!/usr/bin/env node
// Builds data/falkor.json, what Falkor Surface's server serves, from the committed seed's
// register data (packages/seed/data/register) and, for map positions only, the JIC model's
// asset register at the commit the seed was built from (packages/seed/data/meta.json).
// The model is read through `git show`, so a newer jic-model working tree never leaks in.
//
//   node scripts/build-data.mjs             write data/falkor.json
//   node scripts/build-data.mjs --check     exit 1 if data/falkor.json is not what it would write
import { execFileSync } from "node:child_process"
import { readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const MODEL_REPO = process.env.JIC_MODEL_REPO ?? "/home/exedev/projects/chevron-rfp/jic-model"
const here = dirname(fileURLToPath(import.meta.url))
const seed = join(here, "../../../packages/seed/data")
const target = join(here, "../data/falkor.json")

const jsonl = (file) =>
  readFileSync(join(seed, file), "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line))
const meta = JSON.parse(readFileSync(join(seed, "meta.json"), "utf8"))
const objects = jsonl("register/register_objects.jsonl")
const activities = jsonl("register/register_activities.jsonl")
const modelRegister = JSON.parse(
  execFileSync("git", ["-C", MODEL_REPO, "show", `${meta.model.commit}:out/asset-register.json`], { encoding: "utf8", maxBuffer: 64 << 20 })
).records

// Positions in model metres (x east, y north). The join is the tag, checked on the GlobalId.
const position = new Map()
for (const r of modelRegister) {
  if (!r.position) continue
  position.set(r.tag, { globalId: r.global_id, xy: [Math.round(r.position.x * 10) / 10, Math.round(r.position.y * 10) / 10] })
}

const workByTag = new Map()
for (const a of activities) {
  if (a.status === "Complete") continue
  if (!workByTag.has(a.tag)) workByTag.set(a.tag, [])
  workByTag.get(a.tag).push({ id: a.activityId, title: a.title, kind: a.kind, discipline: a.discipline, status: a.status, planned: a.planned, blockedReason: a.blockedReason })
}

const UNIT = { degC: "°C" }
const assets = {}
const aliases = {}
const mismatches = []
for (const o of objects) {
  const seen = assets[o.tag]
  if (seen) {
    // A duplicate register record of the same tag (a planted defect): count it, keep the first.
    seen.registerRecords++
    continue
  }
  const at = position.get(o.tag) ?? null
  if (at && o.globalId && at.globalId !== o.globalId) mismatches.push(o.tag)
  const attributes = [...o.attributes]
    .sort((a, b) => Number(b.critical) - Number(a.critical))
    .slice(0, 6)
    .map((a) => ({ label: a.label, unit: a.unit ? (UNIT[a.unit] ?? a.unit) : null, value: a.notApplicable ? "N/A" : a.value, critical: a.critical }))
  assets[o.tag] = {
    tag: o.tag,
    description: o.description,
    area: o.area,
    system: o.system,
    subsystem: o.subsystem,
    className: o.equipmentClassName,
    discipline: o.discipline,
    vendor: o.vendor,
    modelled: o.modelStatus === "modelled",
    parentTag: o.related.find((r) => r.relation === "Parent")?.tag ?? null,
    registerRecords: 1,
    aliases: o.aliases.map((a) => ({ alias: a.alias, type: a.type })),
    attributes,
    documents: o.documents.length,
    work: (workByTag.get(o.tag) ?? []).sort((a, b) => (a.status === b.status ? a.planned.localeCompare(b.planned) : a.status === "Blocked" ? -1 : 1)),
    xy: at?.xy ?? null,
  }
  for (const a of o.aliases) {
    if (a.alias === o.tag) continue
    aliases[a.alias] ??= []
    if (!aliases[a.alias].includes(o.tag)) aliases[a.alias].push(o.tag)
  }
}
if (mismatches.length) throw new Error(`GlobalId differs between the seed and the model for ${mismatches.join(", ")}`)

// Map views: the whole field, and the two sites the UC0 and UC2 stories happen at.
const list = Object.values(assets)
const bounds = (xys, pad) => {
  const xs = xys.map((p) => p[0])
  const ys = xys.map((p) => p[1])
  return [Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) + pad, Math.max(...ys) + pad].map((n) => Math.round(n))
}
const inAreas = (areas) => list.filter((a) => a.xy && areas.includes(a.area)).map((a) => a.xy)
const views = [
  { id: "field", title: "Field", bounds: bounds(list.filter((a) => a.xy).map((a) => a.xy), 300) },
  { id: "station", title: "Subsea station", bounds: bounds(inAreas(["SCS", "SCMS", "TIE"]), 12) },
  { id: "fcs", title: "Field control station", bounds: bounds(inAreas(["FCS"]), 12) },
]

/** Convex hull, monotone chain. */
function hull(points) {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  if (p.length < 3) return p
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  const half = (pts) => {
    const out = []
    for (const q of pts) {
      while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], q) <= 0) out.pop()
      out.push(q)
    }
    out.pop()
    return out
  }
  return [...half(p), ...half([...p].reverse())]
}
const AREA_TITLE = { SCS: "Subsea compression station", SCMS: "Subsea control and monitoring", TIE: "Tie-ins", FCS: "Field control station", MOR: "Mooring", PWR: "Power and umbilicals" }
const areas = Object.entries(AREA_TITLE).map(([id, title]) => ({ id, title, hull: hull(inAreas([id])) }))

const data = {
  notice: "Synthetic demo data, not project data",
  source: { model: meta.model.commit, dataDate: meta.model.dataDate },
  views,
  areas,
  assets,
  aliases,
}
const text = JSON.stringify(data) + "\n"
if (process.argv.includes("--check")) {
  const current = readFileSync(target, "utf8")
  if (current !== text) {
    console.error("data/falkor.json is stale: run pnpm --filter capitcalc-falkor data:build")
    process.exit(1)
  }
  console.log("data/falkor.json is current")
} else {
  writeFileSync(target, text)
  const placed = list.filter((a) => a.xy).length
  console.log(`data/falkor.json: ${(text.length / 1e6).toFixed(2)} MB, ${list.length} tags (${placed} placed), ${Object.keys(aliases).length} aliases, model ${meta.model.commit.slice(0, 7)}`)
}
