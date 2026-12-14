#!/usr/bin/env node
// pnpm seed:load [--prod] [register|docs|backbone|pid|cms|findings|tracking|schedule ...] — replaces each app's tables on the
// dev deployment (production with --prod) with the committed seed (every app when none is
// named). Idempotent:
// every run ends with exactly the seed rows; changes and log entries are cleared.
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const backend = join(dirname(fileURLToPath(import.meta.url)), "..")
const data = join(backend, "../seed/data")
const tables = {
  register: ["register_objects", "register_activities", "register_changes", "register_log"],
  docs: ["docs_documents", "docs_previews"],
  backbone: ["backbone_tags", "backbone_links", "backbone_unmatched"],
  pid: ["pid_items", "pid_drawings", "pid_drops"],
  findings: ["findings_reviews", "findings_notifications", "findings_runs"],
  tracking: ["tracking_escalations"],
  schedule: ["schedule_projects", "schedule_wbs", "schedule_activities", "schedule_versions", "schedule_tags", "schedule_log"],
  cms: ["cms_statuses", "cms_subsystems", "cms_checksheets", "cms_punch", "cms_certificates", "cms_changes", "cms_log"],
}
const args = process.argv.slice(2)
const target = args.includes("--prod") ? ["--prod"] : []
const named = args.filter((a) => a !== "--prod")
const apps = named.length ? named : Object.keys(tables)
for (const app of apps) {
  if (!tables[app]) throw new Error(`unknown app ${app}; use ${Object.keys(tables).join(", ")}`)
  for (const table of tables[app]) {
    const file = join(data, app, `${table}.jsonl`)
    const rows = readFileSync(file, "utf8").split("\n").filter(Boolean).length
    execFileSync("npx", ["convex", "import", ...target, "--table", table, "--replace", "-y", "--format", "jsonLines", file], {
      cwd: backend,
      stdio: ["ignore", "ignore", "inherit"],
    })
    console.log(`${table}: ${rows} rows`)
  }
}
