import "server-only"

import { readFileSync } from "node:fs"
import { join } from "node:path"

import type { ApplicableTag, EclClass, Library, TagLookup } from "@/lib/types"

interface EclData extends Library {
  /** Tag -> [class id, register description]. */
  tags: Record<string, [string, string]>
}

// data/ecl.json is built by scripts/build-data.mjs. Read on the server only; the page gets
// the class list once and a class's tags on request.
const data = JSON.parse(readFileSync(join(process.cwd(), "data/ecl.json"), "utf8")) as EclData
const library: Library = { version: data.version, source: data.source, classes: data.classes }
const byClass = new Map<string, ApplicableTag[]>(data.classes.map((c) => [c.id, []]))
for (const [tag, [classId, description]] of Object.entries(data.tags)) byClass.get(classId)!.push({ tag, description })
for (const list of byClass.values()) list.sort((a, b) => a.tag.localeCompare(b.tag))

export function getLibrary(): Library {
  return library
}

export function findClass(id: string): EclClass | undefined {
  return data.classes.find((c) => c.id === id)
}

export function applicableTags(classId: string): ApplicableTag[] | null {
  return byClass.get(classId) ?? null
}

export function lookupTag(text: string): TagLookup {
  const tag = data.tags[text] ? text : text.toUpperCase()
  const hit = data.tags[tag]
  return hit ? { kind: "tag", tag, classId: hit[0], description: hit[1] } : { kind: "unknown", text }
}
