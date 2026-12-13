import "server-only"

import { readFileSync } from "node:fs"
import { join } from "node:path"

import type { Finding, Run, TagValues } from "@/lib/types"

// data/run.json and data/tags.json are what the validation run wrote (scripts/build-data.ts).
// Read on the server only.
const read = <T>(file: string) => JSON.parse(readFileSync(join(process.cwd(), "data", file), "utf8")) as T
const run = read<Run>("run.json")
let tags: Record<string, TagValues> | null = null
const tagIndex = () => (tags ??= read<Record<string, TagValues>>("tags.json"))

export function getRun(): Run {
  return run
}

export function findFinding(id: string): Finding | undefined {
  return run.findings.find((f) => f.id === id)
}

/** A tag's values with their provenance, or null when the register has no record of it. */
export function tagValues(text: string): TagValues | null {
  const all = tagIndex()
  return all[text] ?? all[text.toUpperCase()] ?? null
}

export interface Extraction {
  tag: string
  key: string
  label: string
  value: TagValues["rows"][number]["datasheet"]
  unit: string | null
  confidence: number
  document: string
  revision: string
  /** The register's value for the same attribute. */
  register: TagValues["rows"][number]["register"]
}

/** Every datasheet value the extraction flagged as uncertain, least confident first: what a reviewer checks first. */
export function uncertainExtractions(): Extraction[] {
  const out: Extraction[] = []
  for (const t of Object.values(tagIndex())) {
    if (!t.datasheet) continue
    for (const r of t.rows) {
      if (r.uncertain === undefined) continue
      out.push({ tag: t.tag, key: r.key, label: r.label, value: r.datasheet, unit: r.datasheetUnit ?? r.unit, confidence: r.uncertain, document: t.datasheet.document, revision: t.datasheet.revision, register: r.register })
    }
  }
  return out.sort((a, b) => a.confidence - b.confidence || a.tag.localeCompare(b.tag))
}

/** How the run's extractions split: given by a vendor feed, or read by OCR. */
export function extractionTotals() {
  let provided = 0
  let inferred = 0
  for (const t of Object.values(tagIndex())) {
    if (!t.datasheet) continue
    const n = t.rows.filter((r) => r.datasheet !== null).length
    if (t.datasheet.extraction.kind === "provided") provided += n
    else inferred += n
  }
  return { provided, inferred }
}
