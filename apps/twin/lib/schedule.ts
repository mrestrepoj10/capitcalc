// The 4D schedule overlay's time dimension (RFP 3.3): which state each installation activity is in
// at a date, in one of three schedule versions, and so the colour of the elements of its work pack.
// No rescheduling: every date is read from Primavera's exports (scripts/build-data.mjs). Pure.

import type { ElementRef } from "@/lib/overlays"

export const VERSION_KEYS = ["baseline", "current", "S1"] as const
export type VersionKey = (typeof VERSION_KEYS)[number]

/** A date in a schedule version: what the 4D overlay paints. Days are ISO dates, compared as strings. */
export interface When {
  version: VersionKey
  day: string
}

export type ActivityState = "not-started" | "in-progress" | "complete"
/** The legend's status keys, in its order. */
export const STATE_KEYS = ["not-started", "in-progress", "complete", "late"] as const
const RANK: Record<ActivityState, number> = { "not-started": 0, "in-progress": 1, complete: 2 }

export interface ScheduleActivity {
  name: string
  /** What the activity links to in the model: a work pack it installs, a whole sub-system, or nothing (the project). */
  scope: "work_pack" | "subsystem" | "project"
  workPack: string | null
  /** Sub-system code ("41-02"), null for a project-level activity. */
  subsystem: string | null
  /** Primavera's own critical flag on the current schedule. */
  critical: boolean
  /** [start, finish] per version. */
  dates: Record<VersionKey, [string, string]>
}

export interface ScheduleVersion {
  key: VersionKey
  label: string
  /** The Primavera project it was read from (its short name). */
  source: string
  title: string
  basis: string
}

/** A conflict the model derived from Primavera's dates, vessel and work-area codes. */
export interface Conflict {
  id: string
  kind: string
  description: string
  from: string
  to: string
  activities: string[]
  subsystems: string[]
  vessel: string | null
  workAreas: string[]
  /** How it was found: always derived, never a Primavera record. */
  source: string
  /** The scenario that resolves it, if one does. */
  resolvedBy: string | null
  temporaryWorks: string[]
}

/** Temporary works, staging, access and crane areas: demonstration assumptions, not model objects. */
export interface TemporaryWork {
  id: string
  name: string
  kind: string
  activities: string[]
  from: string
  to: string
  basis: string
  note: string
}

export interface Timeline {
  /** The current schedule's data date. */
  dataDate: string
  /** The earliest start and latest finish over every activity of every version. */
  range: { from: string; to: string }
  versions: ScheduleVersion[]
  /** Every activity of the current schedule, by activity id. */
  activities: Record<string, ScheduleActivity>
  /** The installation activity of each work pack. */
  installation: Record<string, string>
  /** Register tags with no model object, and the installation activity that names them. */
  unmodelled: Record<string, string>
  lookAhead: { name: string; days: number; from: string; to: string }[]
  conflicts: Conflict[]
  temporaryWorks: Record<string, TemporaryWork>
  /** Where the conflicts and temporary works come from, as the model says. */
  derivedFrom: string
}

/** Complete if it finished by the day, in progress if it started by it, else not started. */
export function stateAt([start, finish]: readonly [string, string], day: string): ActivityState {
  if (finish <= day) return "complete"
  if (start <= day) return "in-progress"
  return "not-started"
}

/** An activity's legend key at a date: its state, or late when it ranks below the baseline's state then. */
export function statusAt(activity: ScheduleActivity, when: When): (typeof STATE_KEYS)[number] {
  const state = stateAt(activity.dates[when.version], when.day)
  if (when.version !== "baseline" && RANK[state] < RANK[stateAt(activity.dates.baseline, when.day)]) return "late"
  return state
}

/** The legend key of every work pack's installation activity at a date, in one pass over the 131 activities. */
export function installationKeys(t: Timeline, when: When): Map<string, string> {
  const keys = new Map<string, string>()
  for (const [workPack, id] of Object.entries(t.installation)) keys.set(workPack, statusAt(t.activities[id]!, when))
  return keys
}

/** What the overlay says of an element at a date: the key of its work pack's installation activity, or none. */
export function timelineStatus(t: Timeline, when: When): (element: ElementRef) => string | null {
  const keys = installationKeys(t, when)
  return (el) => (el.workPack ? (keys.get(el.workPack) ?? null) : null)
}

/** A fingerprint of every installation activity's key: equal fingerprints paint the same picture. */
export function paintSignature(t: Timeline, when: When): string {
  let out = ""
  for (const id of Object.values(t.installation)) out += statusAt(t.activities[id]!, when)[0]
  return out
}

/** Activities whose state at the day differs between two versions, earliest start in the shown version first. */
export function differences(t: Timeline, when: When, other: VersionKey): { id: string; shown: ActivityState; other: ActivityState }[] {
  const out: { id: string; shown: ActivityState; other: ActivityState; start: string }[] = []
  for (const [id, a] of Object.entries(t.activities)) {
    const shown = stateAt(a.dates[when.version], when.day)
    const theirs = stateAt(a.dates[other], when.day)
    if (shown !== theirs) out.push({ id, shown, other: theirs, start: a.dates[when.version][0] })
  }
  return out.sort((x, y) => x.start.localeCompare(y.start) || x.id.localeCompare(y.id)).map(({ id, shown, other }) => ({ id, shown, other }))
}

/**
 * Conflicts whose window holds the day. They were derived on the current schedule's dates, so
 * the baseline has none; S1 shows the same ones, a conflict it resolves marked so.
 */
export function activeConflicts(t: Timeline, when: When): Conflict[] {
  if (when.version === "baseline") return []
  return t.conflicts.filter((c) => c.from <= when.day && when.day <= c.to)
}

const DAY_MS = 86_400_000
/** Days since 1970-01-01 of an ISO date. */
export const dayNumber = (iso: string) => Math.round(Date.parse(`${iso}T00:00:00Z`) / DAY_MS)
export const isoDay = (n: number) => new Date(n * DAY_MS).toISOString().slice(0, 10)
export const addDays = (iso: string, days: number) => isoDay(dayNumber(iso) + days)

// ---- what the 4D view draws over the states (RFP 3.3 steps 1, 3, 5 and 6) ----------------------

/**
 * Marks drawn over an element's state, strongest first: the derived conflict being reviewed, an
 * activity whose state differs from the compared version, and in the look-ahead, work planned to
 * start inside the window that has not started yet (else a ghost like work after it). Apart from
 * the states, the steel and the selection blue under protanopia and deuteranopia (validator run
 * in docs/evidence/twin/palette-4d.txt).
 */
export const MARKS = {
  conflict: { colour: "#f4f4f4", label: "Derived conflict" },
  differs: { colour: "#36e0b0", label: "State differs" },
  planned: { colour: "#b8f075", label: "Planned in the look-ahead" },
} as const
export type MarkKind = keyof typeof MARKS
export const MARK_KINDS = Object.keys(MARKS) as MarkKind[]

/** What the 4D review asks to see on the model besides the date. */
export interface Review {
  /** The version compared against, if any. */
  compare: VersionKey | null
  /** The conflict picked in the review; while comparing, the first active one when null or not active at the date. */
  conflict: string | null
  /** The look-ahead window, when the scrubber shows it. */
  window: { from: string; to: string } | null
}

export interface Marks {
  byWorkPack: Map<string, MarkKind>
  bySubsystem: Map<string, MarkKind>
  /** The conflict drawn: active at the date, on a version other than the baseline. */
  conflict: Conflict | null
  /** Whether the shown version resolves the drawn conflict: then its objects are not marked. */
  resolved: boolean
  /** Equal keys mark the same elements. */
  key: string
}

/** The conflict the review shows at a date: the one picked if it is active then, else the first active one. */
export function reviewedConflict(t: Timeline, when: When, picked: string | null): Conflict | null {
  const active = activeConflicts(t, when)
  return active.find((c) => c.id === picked) ?? active[0] ?? null
}

/** The marks at a date: every activity's work pack (or whole sub-system) with the strongest mark it earns. */
export function marksAt(t: Timeline, when: When, review: Review): Marks {
  const byWorkPack = new Map<string, MarkKind>()
  const bySubsystem = new Map<string, MarkKind>()
  const mark = (id: string, kind: MarkKind) => {
    const a = t.activities[id]
    if (!a) return
    if (a.scope === "work_pack" && a.workPack && !byWorkPack.has(a.workPack)) byWorkPack.set(a.workPack, kind)
    if (a.scope === "subsystem" && a.subsystem && !bySubsystem.has(a.subsystem)) bySubsystem.set(a.subsystem, kind)
  }
  // Drawn once the review asks: a conflict opened, or versions compared. The plain timeline stays the construction sequence.
  const conflict = review.conflict || review.compare ? reviewedConflict(t, when, review.conflict) : null
  const resolved = Boolean(conflict && when.version !== "current" && conflict.resolvedBy === when.version)
  if (conflict && !resolved) for (const id of conflict.activities) mark(id, "conflict")
  if (review.compare && review.compare !== when.version) for (const d of differences(t, when, review.compare)) mark(d.id, "differs")
  if (review.window) {
    const { from, to } = review.window
    for (const id of Object.values(t.installation)) {
      const a = t.activities[id]!
      const [start] = a.dates[when.version]
      // Late work keeps its red: the look-ahead marks only work on time that has not started.
      if (start >= from && start <= to && statusAt(a, when) === "not-started") mark(id, "planned")
    }
  }
  const key = [...byWorkPack, ...bySubsystem].map(([k, v]) => `${k}:${v[0]}`).join(",") + (conflict ? `|${conflict.id}${resolved ? "r" : ""}` : "")
  return { byWorkPack, bySubsystem, conflict, resolved, key }
}

/** An element's mark, if it has one. */
export function markOf(marks: Marks, el: ElementRef): MarkKind | undefined {
  return (el.workPack ? marks.byWorkPack.get(el.workPack) : undefined) ?? marks.bySubsystem.get(el.subsystem)
}
