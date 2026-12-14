import "server-only"

import { readFileSync } from "node:fs"
import { join } from "node:path"
import { gunzipSync } from "node:zlib"

import { api } from "@capitcalc/backend/api"

import { findings } from "@/lib/backend"
import type { Finding, Run, RunLogEntry, RunView, SourceChanges, TagValues } from "@/lib/types"
import { parseInputs, type Inputs } from "@/validation/inputs"
import { changedRecords, compareRuns, withChanges } from "@/validation/rerun"
import { runValidation } from "@/validation/run"

// data/ is what the seed's nightly run read and wrote (scripts/build-data.ts): run 1 as served,
// and its inputs, from which an on-demand run is recomputed with what the sources changed since.
// Read on the server only.
const read = <T>(file: string) => JSON.parse(readFileSync(join(process.cwd(), "data", file), "utf8")) as T
const seedRun = read<Run>("run.json")
let seedTags: Record<string, TagValues> | null = null
let inputs: Inputs | null = null
const baseInputs = () => (inputs ??= parseInputs(gunzipSync(readFileSync(join(process.cwd(), "data", "inputs.json.gz"))).toString("utf8")))

type StoredRun = Awaited<ReturnType<typeof storedRuns>>[number]
type Result = { run: Run; tags: Record<string, TagValues> }

/** What the seed's run read from the register and the P&ID: their exports, with nothing changed since. */
const SEED_SOURCES: SourceChanges = {
  register: { version: seedRun.run.sourceVersions["Asset register"]!, values: [] },
  pid: { version: seedRun.run.sourceVersions["P&ID database"]!, values: [] },
}

const computed = new Map<string, Result>()
/** A run's findings and values: the committed seed run, or the seed's inputs with the run's source changes, computed once per server. */
function resultOf(stored: StoredRun | null): Result {
  if (!stored) return { run: seedRun, tags: (seedTags ??= read<Record<string, TagValues>>("tags.json")) }
  const started = new Date(stored.at).toISOString()
  const id = `${stored.number}@${started}`
  let result = computed.get(id)
  if (!result) {
    result = runValidation(withChanges(baseInputs(), stored.sources, started))
    computed.set(id, result)
  }
  return result
}

/** The on-demand runs, oldest first. Throws a BackendError for a caller without a session. */
export const storedRuns = () => findings.backend.query(api.findings.runs, {})

function logOf(stored: StoredRun[]): RunLogEntry[] {
  const nightly: RunLogEntry = { number: 1, started: seedRun.run.started, trigger: "nightly", byName: null, sourceVersions: seedRun.run.sourceVersions, findings: seedRun.findings.length, resolved: [], raised: [] }
  return [
    nightly,
    ...stored.map(
      (r): RunLogEntry => ({
        number: r.number,
        started: new Date(r.at).toISOString(),
        trigger: "on demand",
        byName: r.byName,
        sourceVersions: { ...seedRun.run.sourceVersions, "Asset register": r.sources.register.version, "P&ID database": r.sources.pid.version },
        findings: r.findings,
        resolved: r.resolved,
        raised: r.raised,
      })
    ),
  ]
}

/** The latest run and its values, with the log of every run. */
export function latest(stored: StoredRun[]): { view: RunView; tags: Record<string, TagValues> } {
  const last = stored.at(-1) ?? null
  const { run, tags } = resultOf(last)
  return { view: { ...run, number: last?.number ?? 1, log: logOf(stored) }, tags }
}

export function findFinding(run: Run, id: string): Finding | undefined {
  return run.findings.find((f) => f.id === id)
}

/** A tag's values with their provenance, or null when the register has no record of it. */
export function tagValues(tags: Record<string, TagValues>, text: string): TagValues | null {
  return tags[text] ?? tags[text.toUpperCase()] ?? null
}

/** Who issues a document, as the DMS index the run read names its originator. */
export function ownerOf(document: string): string {
  return baseInputs().documents.find((d) => d.number === document)?.originator ?? "the document's originator"
}

/** What the register and the P&ID publish now, as the run would read it. */
export async function currentSources(): Promise<SourceChanges> {
  const [register, pid] = await Promise.all([findings.backend.systemQuery(api.register.sourceExport, {}), findings.backend.systemQuery(api.pid.sourceExport, {})])
  return {
    register: { version: register.approved ? `${SEED_SOURCES.register.version} + ${register.approved} approved change${register.approved === 1 ? "" : "s"}` : SEED_SOURCES.register.version, values: register.values },
    pid: { version: pid.drop === null ? SEED_SOURCES.pid.version : `drop ${pid.drop}`, values: pid.values },
  }
}

/** The sources whose version differs from what the latest run read. */
export function changedSince(stored: StoredRun[], now: SourceChanges): string[] {
  const read = stored.at(-1)?.sources ?? SEED_SOURCES
  return [
    ...(read.register.version !== now.register.version || JSON.stringify(read.register.values) !== JSON.stringify(now.register.values) ? ["Asset register"] : []),
    ...(read.pid.version !== now.pid.version || JSON.stringify(read.pid.values) !== JSON.stringify(now.pid.values) ? ["P&ID database"] : []),
  ]
}

/**
 * Run the comparison again on what the sources publish now (RFP 3.4 step 7, the declared refresh:
 * on demand after a source change) and compare it with the latest run. Returns what to record.
 */
export function rerun(stored: StoredRun[], now: SourceChanges) {
  const last = stored.at(-1) ?? null
  const next = runValidation(withChanges(baseInputs(), now, new Date().toISOString()))
  const records = changedRecords(last?.sources ?? null, now)
  const { resolved, raised } = compareRuns(resultOf(last).run, next, {
    register: { version: now.register.version, records: records.register },
    pid: { version: now.pid.version, records: records.pid },
  })
  return { previous: last?.number ?? 1, sources: now, findings: next.run.findings.length, resolved, raised }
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
export function uncertainExtractions(tags: Record<string, TagValues>): Extraction[] {
  const out: Extraction[] = []
  for (const t of Object.values(tags)) {
    if (!t.datasheet) continue
    for (const r of t.rows) {
      if (r.uncertain === undefined) continue
      out.push({ tag: t.tag, key: r.key, label: r.label, value: r.datasheet, unit: r.datasheetUnit ?? r.unit, confidence: r.uncertain, document: t.datasheet.document, revision: t.datasheet.revision, register: r.register })
    }
  }
  return out.sort((a, b) => a.confidence - b.confidence || a.tag.localeCompare(b.tag))
}

/** How the run's extractions split: given by a vendor feed, or read by OCR. */
export function extractionTotals(tags: Record<string, TagValues>) {
  let provided = 0
  let inferred = 0
  for (const t of Object.values(tags)) {
    if (!t.datasheet) continue
    const n = t.rows.filter((r) => r.datasheet !== null).length
    if (t.datasheet.extraction.kind === "provided") provided += n
    else inferred += n
  }
  return { provided, inferred }
}
