#!/usr/bin/env node
// Runs the validation and writes what the findings server serves: data/run.json (the run, its
// findings and dashboards), data/tags.json (every value the run read per tag, for the
// provenance review) and data/inputs.json.gz (what the run read, from which the server reruns it
// after a source change). Rerun after the seed changes.
//
//   node scripts/build-data.ts            write both files
//   node scripts/build-data.ts --check    exit 1 if either file is not what it would write
import { readFileSync, writeFileSync } from "node:fs"
import { gunzipSync, gzipSync } from "node:zlib"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { loadInputs, serializeInputs } from "../validation/inputs.ts"
import { runValidation } from "../validation/run.ts"

const dataDir = join(dirname(fileURLToPath(import.meta.url)), "../data")
const inputs = loadInputs()
const { run, tags } = runValidation(inputs)
const files = { "run.json": JSON.stringify(run) + "\n", "tags.json": JSON.stringify(tags) + "\n", "inputs.json.gz": serializeInputs(inputs) + "\n" }
const read = (file: string) => (file.endsWith(".gz") ? gunzipSync(readFileSync(join(dataDir, file))).toString("utf8") : readFileSync(join(dataDir, file), "utf8"))

if (process.argv.includes("--check")) {
  const stale = Object.entries(files).filter(([file, text]) => read(file) !== text)
  if (stale.length) {
    console.error(`stale: ${stale.map(([f]) => `data/${f}`).join(", ")}; run pnpm --filter capitcalc-findings data:build`)
    process.exit(1)
  }
  console.log("data/run.json, data/tags.json and data/inputs.json.gz are current")
} else {
  for (const [file, text] of Object.entries(files)) writeFileSync(join(dataDir, file), file.endsWith(".gz") ? gzipSync(text, { level: 9 }) : text)
  const byGroup = Object.groupBy(run.findings, (f) => f.group)
  console.log(
    `data/run.json: ${(files["run.json"].length / 1e3).toFixed(0)} kB, ${run.findings.length} findings (${Object.entries(byGroup)
      .map(([g, l]) => `${g} ${l!.length}`)
      .join(", ")}); data/tags.json: ${(files["tags.json"].length / 1e3).toFixed(0)} kB, ${Object.keys(tags).length} tags`
  )
}
