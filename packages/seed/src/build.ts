// pnpm seed:build — rebuilds every app's seed from the JIC model. Rerunnable: it rewrites
// data/ and the preview images from scratch and fails on any model shape change.
import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"

import { buildCms } from "./cms.ts"
import { attributeDefs, buildBackbone, buildDocs, buildPid, buildPidDrops, buildRegister } from "./derive.ts"
import { buildFeeds } from "./feeds.ts"
import { loadModel, repoRoot } from "./load.ts"
import { gridOf } from "./pid-drawing.ts"
import { renderPreviews } from "./render.ts"
import { buildSchedule } from "./schedule.ts"
import type { App, SeedMeta } from "./seed.ts"
import { FEED_FILES, TABLES } from "./seed.ts"

const dataDir = join(repoRoot, "packages/seed/data")
const drawingDir = join(repoRoot, "apps/pid/drawings")
// Kept out of the source as plain text so the repo never spells it.
const BANNED = [Buffer.from("Y2hldnJvbg==", "base64").toString()]

function writeAtomic(path: string, text: string) {
  const lower = text.toLowerCase()
  for (const word of BANNED) if (lower.includes(word)) throw new Error(`${path} would contain a banned name`)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(`${path}.tmp`, text)
  renameSync(`${path}.tmp`, path)
}

const model = loadModel()
const r = model.records

const register = buildRegister({
  register: r["asset-register.json"],
  documents: r["document-register.json"],
  ecl: r["ecl.json"],
  dictionary: r["data-dictionary.json"],
  itrs: r["completions.json"].itrs,
})
const cms = buildCms(r["completions.json"])
const docs = buildDocs(r["document-register.json"])
const pid = buildPid({
  pidTags: r["pid-tags.json"],
  documents: r["document-register.json"],
  register: r["asset-register.json"],
  defs: attributeDefs(r["ecl.json"], r["data-dictionary.json"]),
})
const pidDrops = buildPidDrops({
  stories: r["demo-stories.json"],
  pidTags: r["pid-tags.json"],
  datasheets: r["datasheets.json"],
  documents: r["document-register.json"],
  defs: attributeDefs(r["ecl.json"], r["data-dictionary.json"]),
})
const backbone = buildBackbone({
  register: r["asset-register.json"],
  pidTags: r["pid-tags.json"],
  links: r["tag-document-links.json"],
  index: r["tag-index.json"],
  // The tag list's sheet and grid are placeholders; only a generated sheet knows where a tag is.
  grids: new Map(pid.drawings.flatMap((d) => d.row.hotspots.map((h) => [h.tag, gridOf(h.box)] as const))),
})
const feeds = buildFeeds({
  procurement: r["procurement.json"],
  schedule: r["schedule.json"],
  sources: {
    procurement: { source: model.sources["procurement.json"]!, asOf: model.dataDate },
    schedule: { source: model.sources["schedule.json"]!, asOf: model.dataDate },
    completions: { source: model.sources["completions.json"]!, asOf: model.dataDate },
  },
})
const schedule = buildSchedule({ xer: model.xer, links: r["activity-links.json"], schedule: r["schedule.json"] })
const previews = await renderPreviews(
  model,
  pid.drawings.flatMap((d) => (d.svg && d.row.sheet ? [{ number: d.row.number, svg: d.svg, width: d.row.sheet.width, height: d.row.sheet.height, hotspots: d.row.hotspots }] : []))
)

const rows: Record<(typeof TABLES)[App][number], unknown[]> = {
  register_objects: register.objects,
  register_activities: register.activities,
  register_changes: [],
  register_log: [],
  docs_documents: docs,
  docs_previews: previews,
  backbone_tags: backbone.tags,
  backbone_links: backbone.links,
  backbone_unmatched: backbone.unmatched,
  pid_items: pid.items,
  pid_drawings: pid.drawings.map((d) => d.row),
  pid_drops: pidDrops,
  cms_statuses: cms.statuses,
  cms_subsystems: cms.subsystems,
  cms_checksheets: cms.checksheets,
  cms_punch: cms.punch,
  cms_certificates: cms.certificates,
  cms_changes: [],
  cms_log: [],
  findings_reviews: [],
  findings_notifications: [],
  findings_runs: [],
  tracking_escalations: [],
  schedule_projects: schedule.projects,
  schedule_wbs: schedule.wbs,
  schedule_activities: schedule.activities,
  schedule_versions: schedule.versions,
  schedule_tags: schedule.tags,
  schedule_log: [],
}

rmSync(dataDir, { recursive: true, force: true })
const counts: Record<string, number> = {}
for (const [app, tables] of Object.entries(TABLES)) {
  for (const table of tables) {
    const list = rows[table]
    counts[table] = list.length
    writeAtomic(join(dataDir, app, `${table}.jsonl`), list.map((row) => JSON.stringify(row) + "\n").join(""))
  }
}

// The feeds are read at build time by the panels derived from them; Convex never holds them.
for (const [key, file] of Object.entries(FEED_FILES)) {
  const list = feeds[key as keyof typeof FEED_FILES]
  counts[file] = list.length
  writeAtomic(join(dataDir, "feeds", `${file}.jsonl`), list.map((row) => JSON.stringify(row) + "\n").join(""))
}

// The generated sheets are served by the P&ID app's session-checked route, never public/.
rmSync(drawingDir, { recursive: true, force: true })
for (const d of pid.drawings) if (d.svg && d.row.sheet) writeAtomic(join(drawingDir, d.row.sheet.file), d.svg)

const meta: SeedMeta = {
  model: { commit: model.commit, dirty: model.dirty, dataDate: model.dataDate },
  files: model.hashes,
  tables: counts,
}
writeAtomic(join(dataDir, "meta.json"), JSON.stringify(meta, null, 2) + "\n")
console.log(`seed built from model ${model.commit.slice(0, 7)}${model.dirty ? " (dirty)" : ""}:`, counts)
