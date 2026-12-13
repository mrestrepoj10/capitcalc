// Overlays colour the model by a status that a source holds. One table lists them; each
// entry's data is built by scripts/build-data.mjs into data/overlays/<id>.json and served by
// /api/overlays/<id>. The data says the status of every element by the most specific thing it
// knows (a tag, else its sub-system); the viewer paints it and the legend counts it. Pure: no
// viewer, no React. Adding an overlay is one entry here and one builder in build-data.mjs.

import type { LucideIcon } from "lucide-react"
import { ListChecks, Truck } from "lucide-react"

export interface OverlaySpec {
  title: string
  /** The RFP section that asks for it (docs/TRACEABILITY.md). */
  rfp: string
  icon: LucideIcon
  /** A context.select of a system turns this overlay on for that system (the first overlay in the table that says so). */
  scopedBySystem: boolean
}

export const OVERLAYS = {
  completion: { title: "Completion status", rfp: "3.2", icon: ListChecks, scopedBySystem: true },
  materials: { title: "Late or at-risk material", rfp: "3.5", icon: Truck, scopedBySystem: false },
} as const satisfies Record<string, OverlaySpec>

export type OverlayId = keyof typeof OVERLAYS
export const overlayIds = Object.keys(OVERLAYS) as OverlayId[]
export const isOverlayId = (id: string): id is OverlayId => Object.hasOwn(OVERLAYS, id)

/** One legend row: a status the source holds, its colour in the model, what it means and where it comes from. */
export interface OverlayStatus {
  key: string
  label: string
  /** "#rrggbb", painted on the model and shown as the swatch. */
  colour: string
  meaning: string
  source: string
}

/** What /api/overlays/<id> serves. */
export interface OverlayData {
  id: OverlayId
  /** The source and version the statuses were read from, shown under the legend. */
  source: string
  /** Legend order. */
  statuses: OverlayStatus[]
  /** The status of every element of a sub-system, by sub-system code. */
  bySubsystem: Record<string, string>
  /** A tag's own status where it differs from its sub-system's. */
  byTag: Record<string, string>
  /** Tags the source holds that have no model object, by sub-system code: counted, never painted. */
  unmodelled: Record<string, string[]>
}

/** Elements with no status in scope: greyed, and counted in the legend under this label. */
export const NO_STATUS = { key: "none", label: "No status", colour: "#5b6066", meaning: "The source holds no status for these objects", source: "" } as const

/** What the model says about one element (an IFC product): its own tag and its sub-system code. */
export interface ElementRef {
  tag: string | null
  subsystem: string
}

/** A system or sub-system as the CMS groups them. */
export interface SystemGroup {
  system: string
  subsystems: { code: string; name: string }[]
}

/** Where an overlay paints: the whole model, or one system's or sub-system's elements. */
export type Scope = { kind: "model" } | { kind: "system"; system: string; subsystems: string[] } | { kind: "subsystem"; subsystem: string; name: string }

export function scopeSubsystems(scope: Scope): Set<string> | null {
  return scope.kind === "model" ? null : new Set(scope.kind === "system" ? scope.subsystems : [scope.subsystem])
}

export function scopeLabel(scope: Scope): string {
  if (scope.kind === "model") return "Whole model"
  if (scope.kind === "system") return `System ${scope.system}`
  return `Sub-system ${scope.subsystem} ${scope.name}`
}

/**
 * A system id from another panel, read as the CMS reads it: a sub-system code ("21-01"), a
 * sub-system with its name ("21-01 Liquid Pump Module A"), a system name ("21 Liquid Pumping")
 * or a system code ("21").
 */
export function resolveScope(id: string, systems: SystemGroup[]): Scope | null {
  const text = id.trim()
  const code = text.split(" ")[0]!
  for (const s of systems) {
    const sub = s.subsystems.find((x) => x.code === code && (text === code || text === `${x.code} ${x.name}`))
    if (sub) return { kind: "subsystem", subsystem: sub.code, name: sub.name }
  }
  const system = systems.find((s) => s.system.toLowerCase() === text.toLowerCase() || s.system.split(" ")[0] === text)
  return system ? { kind: "system", system: system.system, subsystems: system.subsystems.map((x) => x.code) } : null
}

/** The status key of an element in scope, or null for none. */
export function statusOf(data: OverlayData, element: ElementRef): string | null {
  return (element.tag ? data.byTag[element.tag] : undefined) ?? data.bySubsystem[element.subsystem] ?? null
}

export interface Tally {
  /** Per status key (and NO_STATUS.key): model objects painted and distinct tags. */
  rows: Record<string, { objects: number; tags: number }>
  objects: number
  /** Tags of the scope with no model object, by status key. */
  unmodelled: Record<string, number>
  unmodelledTotal: number
}

/** Counts what the overlay paints in scope: objects and tags per status, plus the tags with no model object. */
export function tally(data: OverlayData, scope: Scope, elements: readonly ElementRef[]): Tally {
  const within = scopeSubsystems(scope)
  const rows: Tally["rows"] = {}
  const tags = new Map<string, Set<string>>()
  let objects = 0
  for (const el of elements) {
    if (within && !within.has(el.subsystem)) continue
    const key = statusOf(data, el) ?? NO_STATUS.key
    const row = (rows[key] ??= { objects: 0, tags: 0 })
    row.objects++
    objects++
    if (el.tag) {
      const seen = tags.get(key) ?? new Set()
      seen.add(el.tag)
      tags.set(key, seen)
    }
  }
  for (const [key, seen] of tags) rows[key]!.tags = seen.size
  const unmodelled: Record<string, number> = {}
  let unmodelledTotal = 0
  for (const [subsystem, list] of Object.entries(data.unmodelled)) {
    if (within && !within.has(subsystem)) continue
    for (const tag of list) {
      const key = statusOf(data, { tag, subsystem }) ?? NO_STATUS.key
      unmodelled[key] = (unmodelled[key] ?? 0) + 1
      unmodelledTotal++
    }
  }
  return { rows, objects, unmodelled, unmodelledTotal }
}

/** The colour of each element: its status colour in scope, grey with no status, undefined outside the scope. */
export function colourer(data: OverlayData, scope: Scope): (element: ElementRef) => string | undefined {
  const within = scopeSubsystems(scope)
  const colours = new Map(data.statuses.map((s) => [s.key, s.colour]))
  return (el) => {
    if (within && !within.has(el.subsystem)) return undefined
    const key = statusOf(data, el)
    return (key && colours.get(key)) || NO_STATUS.colour
  }
}
