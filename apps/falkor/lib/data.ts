import "server-only"

import { readFileSync } from "node:fs"
import { join } from "node:path"

import type { Asset, AreaSummary, Lookup, MapView, Placement, SearchHit, SiteMap, XY } from "@/lib/types"

interface FalkorData {
  source: SiteMap["source"]
  views: MapView[]
  areas: { id: string; title: string; hull: XY[] }[]
  assets: Record<string, Asset>
  aliases: Record<string, string[]>
}

// data/falkor.json is built by scripts/build-data.mjs from the committed seed. Read on the
// server only; the page gets the map once and one asset at a time.
const data = JSON.parse(readFileSync(join(process.cwd(), "data/falkor.json"), "utf8")) as FalkorData
const { assets, aliases } = data
const list = Object.values(assets)

const centroid = (points: XY[]): XY => [
  points.reduce((s, p) => s + p[0], 0) / points.length,
  points.reduce((s, p) => s + p[1], 0) / points.length,
]

/** A register-only tag stands at its parent, else the middle of its sub-system, else of its area. */
function place(asset: Asset): Placement | null {
  if (asset.xy) return { xy: asset.xy, via: "own" }
  const parent = asset.parentTag ? assets[asset.parentTag] : undefined
  if (parent?.xy) return { xy: parent.xy, via: "parent", of: parent.tag }
  const siblings = list.filter((a) => a.xy && a.subsystem === asset.subsystem).map((a) => a.xy!)
  if (siblings.length) return { xy: centroid(siblings), via: "sub-system", of: asset.subsystem }
  const area = list.filter((a) => a.xy && a.area === asset.area).map((a) => a.xy!)
  return area.length ? { xy: centroid(area), via: "area", of: asset.area } : null
}

/** A tag, an alias of one or more tags, or nothing. */
export function lookup(text: string): Lookup {
  const asset = assets[text] ?? assets[text.toUpperCase()]
  if (asset) return { kind: "asset", asset, placement: place(asset) }
  const of = aliases[text] ?? aliases[text.toUpperCase()]
  if (of) return { kind: "alias", alias: text, tags: of.map((tag) => ({ tag, description: assets[tag]!.description })) }
  return { kind: "unknown", text }
}

const aliasList = Object.entries(aliases)

/** Tags, then aliases, that start with or contain the query. */
export function search(query: string, limit = 12): SearchHit[] {
  const q = query.trim().toUpperCase()
  if (q.length < 2) return []
  const rank = (s: string) => (s.toUpperCase().startsWith(q) ? 0 : s.toUpperCase().includes(q) ? 1 : 2)
  const hit = (a: Asset, via: SearchHit["via"]): SearchHit => ({ tag: a.tag, description: a.description, area: a.area, via })
  const tagHits = list
    .map((a) => ({ a, score: rank(a.tag) }))
    .filter((h) => h.score < 2)
    .sort((x, y) => x.score - y.score || x.a.tag.localeCompare(y.a.tag))
    .map(({ a }) => hit(a, null))
  const aliasHits = aliasList
    .filter(([alias]) => rank(alias) < 2)
    .sort(([x], [y]) => rank(x) - rank(y) || x.localeCompare(y))
    .flatMap(([alias, tags]) =>
      tags.map((tag) => {
        const a = assets[tag]!
        return hit(a, { alias, type: a.aliases.find((x) => x.alias === alias)?.type ?? "alias" })
      })
    )
  const seen = new Set<string>()
  return [...tagHits, ...aliasHits]
    .filter((h) => {
      if (seen.has(h.tag)) return false
      seen.add(h.tag)
      return true
    })
    .slice(0, limit)
}

const areas: AreaSummary[] = data.areas.map((area) => {
  const mine = list.filter((a) => a.area === area.id)
  return {
    ...area,
    tags: mine.length,
    openWork: mine.reduce((n, a) => n + a.work.filter((w) => w.status === "Open").length, 0),
    blockedWork: mine.reduce((n, a) => n + a.work.filter((w) => w.status === "Blocked").length, 0),
    noModelObject: mine.filter((a) => !a.modelled).length,
  }
})

const siteMap: SiteMap = {
  source: data.source,
  views: data.views,
  areas,
  dots: list.filter((a) => a.xy).map((a) => [a.tag, a.xy![0], a.xy![1], a.work.some((w) => w.status === "Blocked") ? 1 : 0]),
}

export function map(): SiteMap {
  return siteMap
}
