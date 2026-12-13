// What Falkor Surface's server says about tags and the site map. Built by scripts/build-data.mjs.

export type XY = [x: number, y: number]

export interface Work {
  id: string
  title: string
  kind: string
  discipline: string
  status: "Open" | "Blocked"
  planned: string
  blockedReason: string | null
}

export interface Asset {
  tag: string
  description: string
  area: string
  system: string
  subsystem: string
  className: string
  discipline: string
  vendor: string | null
  modelled: boolean
  parentTag: string | null
  /** More than one when the register holds a duplicate record of the tag. */
  registerRecords: number
  aliases: { alias: string; type: string }[]
  /** Critical attributes first, at most six. A null value is blank in the register. */
  attributes: { label: string; unit: string | null; value: number | string | null; critical: boolean }[]
  documents: number
  /** Open and blocked check sheets, blocked first. */
  work: Work[]
  /** Model metres, x east and y north; null for a register-only tag. */
  xy: XY | null
}

/** Where the map pins a tag: its own position, or what stands in for a register-only tag. */
export type Placement = { xy: XY; via: "own" } | { xy: XY; via: "parent" | "sub-system" | "area"; of: string }

export type Lookup =
  | { kind: "asset"; asset: Asset; placement: Placement | null }
  | { kind: "alias"; alias: string; tags: { tag: string; description: string }[] }
  | { kind: "unknown"; text: string }

/** One row of the global search. An alias of several tags gives one row per tag. */
export interface SearchHit {
  tag: string
  description: string
  area: string
  via: { alias: string; type: string } | null
}

export interface MapView {
  id: "field" | "station" | "fcs"
  title: string
  /** [minX, minY, maxX, maxY] in model metres. */
  bounds: [number, number, number, number]
}

export interface AreaSummary {
  id: string
  title: string
  hull: XY[]
  tags: number
  openWork: number
  blockedWork: number
  noModelObject: number
}

export interface SiteMap {
  source: { model: string; dataDate: string }
  views: MapView[]
  areas: AreaSummary[]
  /** Every placed tag: [tag, x, y, 1 when it has a blocked check sheet]. */
  dots: [string, number, number, 0 | 1][]
}
