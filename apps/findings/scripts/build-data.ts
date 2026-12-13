#!/usr/bin/env node
// Runs the validation and writes what the findings server serves: data/run.json (the run, its
// findings and dashboards) and data/tags.json (every value the run read per tag, for the
// provenance review). Rerun after the seed changes.
//
//   node scripts/build-data.ts            write both files
//   node scripts/build-data.ts --check    exit 1 if either file is not what it would write
import { readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { loadInputs } from "../validation/inputs.ts"
import { runValidation } from "../validation/run.ts"

const dataDir = join(dirname(fileURLToPath(import.meta.url)), "../data")
const { run, tags } = runValidation(loadInputs())
const files = { "run.json": JSON.stringify(run) + "\n", "tags.json": JSON.stringify(tags) + "\n" }

if (process.argv.includes("--check")) {
  const stale = Object.entries(files).filter(([file, text]) => readFileSync(join(dataDir, file), "utf8") !== text)
  if (stale.length) {
    console.error(`stale: ${stale.map(([f]) => `data/${f}`).join(", ")}; run pnpm --filter capitcalc-findings data:build`)
    process.exit(1)
  }
  console.log("data/run.json and data/tags.json are current")
} else {
  for (const [file, text] of Object.entries(files)) writeFileSync(join(dataDir, file), text)
  const byGroup = Object.groupBy(run.findings, (f) => f.group)
  console.log(
    `data/run.json: ${(files["run.json"].length / 1e3).toFixed(0)} kB, ${run.findings.length} findings (${Object.entries(byGroup)
      .map(([g, l]) => `${g} ${l!.length}`)
      .join(", ")}); data/tags.json: ${(files["tags.json"].length / 1e3).toFixed(0)} kB, ${Object.keys(tags).length} tags`
  )
}
