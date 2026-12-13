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
