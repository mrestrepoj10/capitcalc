import "server-only"

import { readFileSync } from "node:fs"
import { join } from "node:path"

import { isOverlayId, type OverlayData, type SystemGroup } from "@/lib/overlays"
import type { Lookup, ModelInfo, SearchHit, TagRecord } from "@/lib/types"

type Outside = { result: string; system: string | null; subsystem: string | null; pidDrawing: string | null }
interface TwinData {
  source: { commit: string; urn: string; objectKey: string; translatedAt: string; layout: ModelInfo["layout"] }
  viewpoints: ModelInfo["viewpoints"]
  tags: Record<string, TagRecord>
  outside: Record<string, Outside>
  aliases: Record<string, string[]>
  systems: SystemGroup[]
}

// data/twin.json is built by scripts/build-data.mjs from the JIC model at the seed's commit,
// with the APS translation of the layout it names. Read on the server only; the page gets one tag at a time.
const data = JSON.parse(readFileSync(join(process.cwd(), "data/twin.json"), "utf8")) as TwinData
const { tags, outside, aliases } = data

export function modelInfo(): ModelInfo {
  return {
    urn: data.source.urn,
    version: data.source.objectKey.replace(/\.ifc$/, ""),
    commit: data.source.commit,
    translatedAt: Date.parse(data.source.translatedAt),
    layout: data.source.layout,
    viewpoints: data.viewpoints,
    systems: data.systems,
  }
}

const overlays = new Map<string, OverlayData>()
/** An overlay's statuses (data/overlays/<id>.json), or null for an id the table does not list. */
export function overlayData(id: string): OverlayData | null {
  if (!isOverlayId(id)) return null
  let found = overlays.get(id)
  if (!found) {
    found = JSON.parse(readFileSync(join(process.cwd(), `data/overlays/${id}.json`), "utf8")) as OverlayData
    overlays.set(id, found)
  }
  return found
}

/** What the register, the P&ID tag list and the alias index say about a typed tag. */
export function lookup(text: string): Lookup {
  const record = tags[text]
  if (record) return { kind: "register", record }
  const other = outside[text]
  if (other) return { kind: "outside", tag: text, ...other }
  const hits = aliases[text]
  if (hits) return { kind: "alias", alias: text, tags: hits.map((t) => ({ tag: t, description: tags[t]!.description })) }
  return { kind: "unknown", text }
}

const tagList = Object.values(tags)
const aliasList = Object.entries(aliases)

/** Tags and aliases that start with or contain the query, tags first. */
export function search(query: string, limit = 20): SearchHit[] {
  const q = query.trim().toUpperCase()
  if (q.length < 2) return []
  const rank = (s: string) => (s.toUpperCase().startsWith(q) ? 0 : s.toUpperCase().includes(q) ? 1 : 2)
  const tagHits = tagList
    .map((r) => ({ r, score: rank(r.tag) }))
    .filter((h) => h.score < 2)
    .sort((a, b) => a.score - b.score || a.r.tag.localeCompare(b.r.tag))
    .slice(0, limit)
    .map(({ r }): SearchHit => ({ kind: "tag", tag: r.tag, description: r.description, modelled: r.modelStatus === "modelled" }))
  const aliasHits = aliasList
    .filter(([alias]) => rank(alias) < 2 && !tags[alias])
    .sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b))
    .slice(0, limit)
    .map(([alias, of]): SearchHit => ({ kind: "alias", alias, tags: of }))
  return [...tagHits, ...aliasHits].slice(0, limit)
}
