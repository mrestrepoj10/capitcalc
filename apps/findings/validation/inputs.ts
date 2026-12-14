// What the validation run reads: the source exports and the backbone as the committed seed holds
// them (packages/seed/data), and the deliverables the seed does not load into a panel table (the
// datasheet values as extracted, purchase orders, the class library and the rule set), read from
// the JIC model at the commit the seed was built from. A file the seed hashed must still be that
// file, so a newer model working tree never leaks in.
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import type { BackboneLink, BackboneTag, BackboneUnmatched, DocsDocument, PidDrawing, PidItem, RegisterObject } from "@capitcalc/seed"

import type { RuleId, Value } from "../lib/types.ts"

export const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..")
const MODEL_REPO = process.env.JIC_MODEL_REPO ?? resolve(repoRoot, "../chevron-rfp/jic-model")

/** The run reads the JIC model's own repository; a checkout without it can serve the committed data but not rerun it. */
export const modelAvailable = () => existsSync(join(MODEL_REPO, ".git"))

export interface Datasheet {
  tag: string
  vendor_tag: string
  revision: string
  equipment_class: string
  values: Record<string, Value>
  units: Record<string, string>
  extraction: { method: string; confidence: number; uncertain_values: Record<string, { read: Value; confidence: number }> }
  document: string
}

export interface EclClass {
  equipment_class: string
  name: string
  ecl_version?: string
  required_attributes: Array<{ key: string; property: string; unit?: string | null; critical?: boolean; authoritative_source?: string; basis?: string }>
}

export interface RuleSet {
  ecl_version: string
  run: { started: string; refresh: string; source_versions: Record<string, string> }
  rules: Array<{ id: RuleId; name: string; description: string; sources: string[]; finds: string[] }>
}

export interface Inputs {
  model: { commit: string; dataDate: string }
  objects: RegisterObject[]
  pidItems: PidItem[]
  pidDrawings: PidDrawing[]
  documents: DocsDocument[]
  backboneTags: BackboneTag[]
  links: BackboneLink[]
  unmatched: BackboneUnmatched[]
  datasheets: Datasheet[]
  /** Tag to purchase order, from the procurement system's material lines. */
  po: Map<string, string>
  ecl: EclClass[]
  rules: RuleSet
}

const seedDir = join(repoRoot, "packages/seed/data")

function rows<T>(app: string, table: string): T[] {
  return readFileSync(join(seedDir, app, `${table}.jsonl`), "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as T)
}

export function loadInputs(): Inputs {
  const meta = JSON.parse(readFileSync(join(seedDir, "meta.json"), "utf8")) as {
    model: { commit: string; dataDate: string }
    files: Record<string, string>
  }
  const modelFile = <T>(file: string, hashed = true): T => {
    const text = execFileSync("git", ["-C", MODEL_REPO, "show", `${meta.model.commit}:out/${file}`], { encoding: "utf8", maxBuffer: 64 << 20 })
    if (hashed && createHash("sha256").update(text).digest("hex") !== meta.files[file]) {
      throw new Error(`${file} at ${meta.model.commit.slice(0, 7)} is not the file the seed was built from`)
    }
    return (JSON.parse(text) as { records: T }).records
  }
  const procurement = modelFile<{ materials: Array<{ tag: string; po_number: string }> }>("procurement.json")
  return {
    model: { commit: meta.model.commit, dataDate: meta.model.dataDate },
    objects: rows("register", "register_objects"),
    pidItems: rows("pid", "pid_items"),
    pidDrawings: rows("pid", "pid_drawings"),
    documents: rows("docs", "docs_documents"),
    backboneTags: rows("backbone", "backbone_tags"),
    links: rows("backbone", "backbone_links"),
    unmatched: rows("backbone", "backbone_unmatched"),
    datasheets: modelFile("datasheets.json"),
    po: new Map(procurement.materials.map((m) => [m.tag, m.po_number])),
    ecl: modelFile("ecl.json"),
    // Not hashed by the seed; the commit pins it.
    rules: modelFile("validation-rules.json", false),
  }
}

/** The inputs as data/inputs.json.gz holds them (a Map as its entries), and back. */
export function serializeInputs(inputs: Inputs): string {
  return JSON.stringify({ ...inputs, po: [...inputs.po] })
}
export function parseInputs(text: string): Inputs {
  const raw = JSON.parse(text) as Omit<Inputs, "po"> & { po: Array<[string, string]> }
  return { ...raw, po: new Map(raw.po) }
}

/** The model's answer key, for scoring the run in tests only. The run never reads it. */
export function loadAnswerKey(): Array<{ id: string; type: string; tag: string | null; use_case: string; rule: string | null; attribute?: string; classification: string }> {
  const meta = JSON.parse(readFileSync(join(seedDir, "meta.json"), "utf8")) as { model: { commit: string } }
  const text = execFileSync("git", ["-C", MODEL_REPO, "show", `${meta.model.commit}:out/planted-defects.json`], { encoding: "utf8", maxBuffer: 64 << 20 })
  return (JSON.parse(text) as { records: ReturnType<typeof loadAnswerKey> }).records
}
