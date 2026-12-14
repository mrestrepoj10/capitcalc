// What the twin's server says about tags and the model. Built by scripts/build-data.mjs.

import type { SystemGroup } from "@/lib/overlays"

export interface TagRecord {
  tag: string
  description: string
  equipmentClass: string
  system: string
  subsystem: string
  parentTag: string | null
  modelStatus: "modelled" | "no_model_object"
  globalId: string | null
  /** More than one when the register holds a duplicate record of the tag. */
  registerRecords: number
  pidTag: string | null
  aliases: { alias: string; type: string; provenance: "given" | "derived" }[]
  critical: { library: string; attributes: { key: string; label: string; unit: string | null; value: number | string | null }[] } | null
  vendor: { name: string | null; vendorTag: string | null; purchaseOrder: { number: string; line: number; stage: string } | null }
  /** Check sheets the iPIMS CMS holds for the tag, by type (A, B); null for none. */
  checksheets: { A: number; B: number } | null
  /** `grid` is the zone where the generated sheet placed the tag; null when no sheet is generated. */
  drawings: { number: string; kind: "P&ID" | "Layout"; revision: string | null; grid: string | null }[]
  documents: {
    number: string
    type: string
    title: string | null
    revision: string | null
    provenance: "given" | "derived"
    status: string
    inDms: boolean
  }[]
}

export type Lookup =
  | { kind: "register"; record: TagRecord }
  | { kind: "outside"; tag: string; result: string; system: string | null; subsystem: string | null; pidDrawing: string | null }
  | { kind: "alias"; alias: string; tags: { tag: string; description: string }[] }
  | { kind: "unknown"; text: string }

export type SearchHit =
  | { kind: "tag"; tag: string; description: string; modelled: boolean }
  | { kind: "alias"; alias: string; tags: string[] }

export interface Viewpoint {
  id: string
  title: string
  description: string
  /** Model metres; the viewer subtracts the model's globalOffset. */
  position: [number, number, number]
  target: [number, number, number]
  up: [number, number, number]
  projection: "perspective" | "orthographic"
  fov: number
  /** Storey names to hide for this view. */
  hide: string[]
}

export interface ModelInfo {
  /** The CMS's systems and their sub-systems: how a system selection is scoped. */
  systems: SystemGroup[]
  urn: string
  /** The translated object, e.g. jic-synthetic-compact-20261214b. */
  version: string
  commit: string
  /** When the model was translated, ms since epoch: the freshness of this derived view. */
  translatedAt: number
  viewpoints: Viewpoint[]
  /** The layout translated and what it does to scale, said in the viewer's chrome. */
  layout: { name: string; note: string }
}
