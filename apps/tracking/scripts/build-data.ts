#!/usr/bin/env node
// Runs the tracking rules over the seed's feeds and writes what the tracking server serves:
// data/tracking.json. Rerun after the seed changes.
//
//   node scripts/build-data.ts            write it
//   node scripts/build-data.ts --check    exit 1 if it is not what it would write
import { readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { buildTracking } from "../derive/build.ts"
import { loadInputs } from "../derive/inputs.ts"

const file = join(
  dirname(fileURLToPath(import.meta.url)),
  "../data/tracking.json"
)
const data = buildTracking(loadInputs())
const text = JSON.stringify(data) + "\n"

if (process.argv.includes("--check")) {
  if (readFileSync(file, "utf8") !== text) {
    console.error(
      "stale: data/tracking.json; run pnpm --filter capitcalc-tracking data:build"
    )
    process.exit(1)
  }
  console.log("data/tracking.json is current")
} else {
  writeFileSync(file, text)
  const c = data.summary.counts
  console.log(
    `data/tracking.json: ${(text.length / 1e3).toFixed(0)} kB, ${c.materials} materials, late ${c.late}, at risk ${c.atRisk}, unknown ${c.risk.Unknown}; clearance ${Object.entries(
      c.clearance
    )
      .map(([k, n]) => `${k} ${n}`)
      .join(", ")}`
  )
}
