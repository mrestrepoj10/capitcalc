// Overlays colour the model by a status that a source holds. One table lists them; each
// entry's data is built by scripts/build-data.mjs into data/overlays/<id>.json and served by
// /api/overlays/<id>. The data says the status of every element by the most specific thing it
// knows (a tag, else its sub-system), or, for an overlay over time, by the activity that
// installs its work pack at a date in a schedule version; the viewer paints it and the legend
// counts it, both through one status function. Pure: no viewer, no React. Adding an overlay is
// one entry here and one builder in build-data.mjs.

import type { LucideIcon } from "lucide-react"
import { GanttChart, ListChecks, Truck } from "lucide-react"

import { timelineStatus, type Timeline, type When } from "@/lib/schedule"

export interface OverlaySpec {
  title: string
  /** The RFP section that asks for it (docs/TRACEABILITY.md). */
  rfp: string
  icon: LucideIcon
  /** A context.select of a system turns this overlay on for that system (the first overlay in the table that says so). */
  scopedBySystem: boolean
  /**
   * Turned on over the whole model, the camera frames the elements it gives a status of their own: the few
   * it flags, spread over the field, which the view it was turned on from mostly left out of frame.
   */
  framesFlagged: boolean
}

export const OVERLAYS = {
  completion: { title: "Completion status", rfp: "3.2", icon: ListChecks, scopedBySystem: true, framesFlagged: false },
  materials: { title: "Late or at-risk material", rfp: "3.5", icon: Truck, scopedBySystem: false, framesFlagged: true },
  schedule: { title: "4D schedule", rfp: "3.3", icon: GanttChart, scopedBySystem: false, framesFlagged: false },
} as const satisfies Record<string, OverlaySpec>

export type OverlayId = keyof typeof OVERLAYS
export const overlayIds = Object.keys(OVERLAYS) as OverlayId[]
export const isOverlayId = (id: string): id is OverlayId => Object.hasOwn(OVERLAYS, id)

/**
 * How the model draws an element: a "#rrggbb" tint over its shading, its own material (it is
 * there, nothing to flag), or a ghost (not there yet: faint, and a click goes through it).
 */
export type Paint = `#${string}` | "own" | "ghost"

/** One legend row: a status the source holds, how the model draws it, what it means and where it comes from. */
export type OverlayStatus = {
  key: string
  label: string
  meaning: string
  source: string
} & (
  | {
      /** "#rrggbb", painted on the model and shown as the swatch. */
      colour: string
      look?: undefined
    }
  | { look: "own" | "ghost"; colour?: undefined }
)

/** How the model draws a status, and so its swatch. */
export const paintOf = (status: OverlayStatus): Paint => status.look ?? (status.colour as `#${string}`)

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
  /** An overlay over time: a date and a schedule version select what paints (lib/schedule.ts). */
  timeline?: Timeline
  /** The overlay's own name and meaning for elements it gives no status, and how it draws them (NO_STATUS otherwise). */
  noStatus?: { label: string; meaning: string; look?: "own" }
  /** What it flags, grouped where it is installed, worst first: labelled in the scene, so the whole-field view says what each flagged cluster is. */
  groups?: FlaggedGroup[]
}

/** A sub-system's flagged tags, or a system's where its sub-systems flag one status (RFP 3.5 step 1): one label in the scene. */
export interface FlaggedGroup {
  /** The sub-system code, or the system code. */
  id: string
  /** Its name. */
  name: string
  /** Worst first: the overlay's status key, the source's own status word ("late", "on hold", "unknown") and what the tag is. */
  tags: { tag: string; status: string; word: string; description: string }[]
}

/** Elements with no status in scope: greyed, and counted in the legend under this label. */
export const NO_STATUS = { key: "none", label: "No status", colour: "#5b6066", meaning: "The source holds no status for these objects", source: "" } as const

/** The legend row for elements with no status, in the overlay's own words. */
export function noStatusOf(data: OverlayData): OverlayStatus {
  if (!data.noStatus) return NO_STATUS
  const { look, ...text } = data.noStatus
  return look ? { key: NO_STATUS.key, source: "", ...text, look } : { ...NO_STATUS, ...text }
}

/** What the model says about one element (an IFC product): its own tag, its sub-system code and its work pack. */
export interface ElementRef {
  tag: string | null
  subsystem: string
  /** JIC_Tag.WorkPackage: what an installation activity installs. */
  workPack: string | null
}

/** The status of an element, or null for none. */
export type StatusFn = (element: ElementRef) => string | null

/** A system or sub-system as the CMS groups them. */
export interface SystemGroup {
  system: string
  subsystems: { code: string; name: string }[]
}

/**
 * Where an overlay paints: the whole model, or one system's or sub-system's elements. A system may
 * have one sub-system picked (RFP 3.2 steps 1 and 2): every sub-system of the system is painted so
 * they compare, the picked one at full colour and the rest muted.
 */
export type Scope =
  | { kind: "model" }
  | { kind: "system"; system: string; subsystems: string[]; picked?: { code: string; name: string } }
  | { kind: "subsystem"; subsystem: string; name: string }

export function scopeSubsystems(scope: Scope): Set<string> | null {
  return scope.kind === "model" ? null : new Set(scope.kind === "system" ? scope.subsystems : [scope.subsystem])
}

export function scopeLabel(scope: Scope): string {
  if (scope.kind === "model") return "Whole model"
  if (scope.kind === "system" && scope.picked) return `Sub-system ${scope.picked.code} ${scope.picked.name}`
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

/** A sub-system seen among its system's sub-systems; any other scope as it is. */
export function withinSystem(scope: Scope, systems: SystemGroup[]): Scope {
  if (scope.kind !== "subsystem") return scope
  const system = systems.find((s) => s.subsystems.some((x) => x.code === scope.subsystem))
  if (!system) return scope
  return { kind: "system", system: system.system, subsystems: system.subsystems.map((x) => x.code), picked: { code: scope.subsystem, name: scope.name } }
}

/** What a scope frames: every sub-system it paints, so a picked one is seen beside the rest of its system. */
export function framedSubsystems(scope: Scope): string[] {
  return [...(scopeSubsystems(scope) ?? [])]
}

/** The background the muted sub-systems of a picked system fade toward: the scene's own grey. */
const MUTE_TOWARD = [44, 47, 51] as const
/** How far toward it: enough that the picked sub-system leads, little enough that every stage still reads. */
const MUTE = 0.55
const mutedCache = new Map<string, `#${string}`>()
/** A tint faded toward the scene's background. */
export function muted(hex: `#${string}`): `#${string}` {
  let out = mutedCache.get(hex)
  if (!out) {
    const n = Number.parseInt(hex.slice(1), 16)
    const mix = (c: number, i: number) => Math.round(c + (MUTE_TOWARD[i]! - c) * MUTE)
    out = `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c, i) => mix(c, i).toString(16).padStart(2, "0")).join("")}`
    mutedCache.set(hex, out)
  }
  return out
}

/** The status key of an element by a static overlay's data, or null for none. */
export function statusOf(data: OverlayData, element: ElementRef): string | null {
  return (element.tag ? data.byTag[element.tag] : undefined) ?? data.bySubsystem[element.subsystem] ?? null
}

/** How an overlay says the status of an element: its data alone, or its timeline at a date in a version. */
export function statusFunction(data: OverlayData, when: When | null): StatusFn {
  if (data.timeline) {
    if (!when) throw new Error(`the ${data.id} overlay needs a date and a version`)
    return timelineStatus(data.timeline, when)
  }
  return (el) => statusOf(data, el)
}

const unmodelledCache = new WeakMap<OverlayData, ElementRef[]>()
/** The tags the overlay's source holds with no model object, as the elements they would be. */
export function unmodelledRefs(data: OverlayData): readonly ElementRef[] {
  let refs = unmodelledCache.get(data)
  if (!refs) {
    refs = data.timeline
      ? Object.entries(data.timeline.unmodelled).map(([tag, id]) => {
          const a = data.timeline!.activities[id]!
          return { tag, subsystem: a.subsystem ?? "", workPack: a.workPack }
        })
      : Object.entries(data.unmodelled).flatMap(([subsystem, tags]) => tags.map((tag) => ({ tag, subsystem, workPack: null })))
    unmodelledCache.set(data, refs)
  }
  return refs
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
export function tally(status: StatusFn, scope: Scope, elements: readonly ElementRef[], unmodelledTags: readonly ElementRef[]): Tally {
  const within = scopeSubsystems(scope)
  const rows: Tally["rows"] = {}
  const tags = new Map<string, Set<string>>()
  let objects = 0
  for (const el of elements) {
    if (within && !within.has(el.subsystem)) continue
    const key = status(el) ?? NO_STATUS.key
    const row = (rows[key] ??= { objects: 0, tags: 0 })
    row.objects++
    objects++
    if (el.tag) {
      let seen = tags.get(key)
      if (!seen) tags.set(key, (seen = new Set()))
      seen.add(el.tag)
    }
  }
  for (const [key, seen] of tags) rows[key]!.tags = seen.size
  const unmodelled: Record<string, number> = {}
  let unmodelledTotal = 0
  for (const ref of unmodelledTags) {
    if (within && !within.has(ref.subsystem)) continue
    const key = status(ref) ?? NO_STATUS.key
    unmodelled[key] = (unmodelled[key] ?? 0) + 1
    unmodelledTotal++
  }
  return { rows, objects, unmodelled, unmodelledTotal }
}

/** How each element is drawn: its status's paint in scope, the no-status row's without one, undefined outside the scope. */
export function colourer(data: OverlayData, status: StatusFn, scope: Scope): (element: ElementRef) => Paint | undefined {
  const within = scopeSubsystems(scope)
  const picked = scope.kind === "system" ? scope.picked?.code : undefined
  const paints = new Map(data.statuses.map((s) => [s.key, paintOf(s)]))
  const none = paintOf(noStatusOf(data))
  return (el) => {
    if (within && !within.has(el.subsystem)) return undefined
    const key = status(el)
    const paint = (key && paints.get(key)) || none
    return picked && el.subsystem !== picked && paint.startsWith("#") ? muted(paint as `#${string}`) : paint
  }
}
