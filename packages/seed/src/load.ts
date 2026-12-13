// Reads the JIC model's sidecar files and parses them at the boundary.
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { z } from "zod"

import { Envelope, MODEL_FILES, XER_FILES, type ModelFile, type ModelRecords } from "./model.ts"

export const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..")
export const modelDir = resolve(process.env.JIC_MODEL_DIR ?? join(repoRoot, "../chevron-rfp/jic-model"))

export interface LoadedModel {
  records: ModelRecords
  /** Each Primavera export's text, by schedule version. */
  xer: Record<keyof typeof XER_FILES, string>
  dataDate: string
  hashes: Record<string, string>
  /** Each file's envelope `source`: the system it stands in for. */
  sources: Record<string, string>
  commit: string
  dirty: boolean
}

export function loadModel(): LoadedModel {
  const records = {} as Record<ModelFile, unknown>
  const hashes: Record<string, string> = {}
  const sources: Record<string, string> = {}
  const dates = new Set<string>()
  const failures: string[] = []

  for (const [file, schema] of Object.entries(MODEL_FILES) as Array<[ModelFile, z.ZodType | null]>) {
    const path = join(modelDir, "out", file)
    const text = readFileSync(path, "utf8")
    hashes[file] = createHash("sha256").update(text).digest("hex")
    const envelope = Envelope.safeParse(JSON.parse(text))
    if (!envelope.success) {
      failures.push(`${file} envelope:\n${z.prettifyError(envelope.error)}`)
      continue
    }
    dates.add(envelope.data.data_date)
    sources[file] = envelope.data.source
    if (!schema) continue
    const parsed = schema.safeParse(envelope.data.records)
    if (!parsed.success) failures.push(`${file}:\n${z.prettifyError(parsed.error)}`)
    else records[file] = parsed.data
  }

  const xer = {} as Record<keyof typeof XER_FILES, string>
  for (const [version, file] of Object.entries(XER_FILES) as Array<[keyof typeof XER_FILES, string]>) {
    const text = readFileSync(join(modelDir, "out", file), "utf8")
    hashes[file] = createHash("sha256").update(text).digest("hex")
    xer[version] = text
  }

  if (failures.length) {
    throw new Error(`the JIC model changed shape; update packages/seed/src/model.ts\n\n${failures.join("\n\n")}`)
  }
  if (dates.size !== 1) throw new Error(`model files disagree on data_date: ${[...dates].join(", ")}`)

  const git = (...args: string[]) => execFileSync("git", ["-C", modelDir, ...args], { encoding: "utf8" }).trim()
  return {
    records: records as ModelRecords,
    xer,
    dataDate: [...dates][0]!,
    hashes,
    sources,
    commit: git("rev-parse", "HEAD"),
    // Only the files read count: the model session may leave other outputs uncommitted.
    dirty: git("status", "--porcelain", "--", ...[...Object.keys(MODEL_FILES), ...Object.values(XER_FILES)].map((f) => `out/${f}`)).length > 0,
  }
}
