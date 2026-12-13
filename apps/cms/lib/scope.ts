import type { CmsChecksheetRow, CmsPunchRow, CmsSubsystem } from "@capitcalc/backend/types"

/** What a deep link opens first. */
export type Initial = { kind: "tag" | "subsystem" | "itr" | "punch"; id: string }

/** What the CMS is showing records for: one tag, one sub-system, or one system's sub-systems. */
export type Scope = { kind: "tag"; id: string } | { kind: "subsystem"; id: string } | { kind: "system"; id: string }

/** The record open in the detail pane. */
export type Selected = { kind: "subsystem"; id: string } | { kind: "itr"; id: string } | { kind: "punch"; id: string }

export type View = "systems" | "checksheets" | "punch" | "approvals"

export interface Tally {
  aTotal: number
  aComplete: number
  bTotal: number
  bComplete: number
  blocked: number
  pending: number
  punchAOpen: number
  punchBOpen: number
}

export function tally(checksheets: CmsChecksheetRow[], punch: CmsPunchRow[]): Tally {
  const of = (type: "A" | "B") => checksheets.filter((c) => c.type === type)
  return {
    aTotal: of("A").length,
    aComplete: of("A").filter((c) => c.status === "Complete").length,
    bTotal: of("B").length,
    bComplete: of("B").filter((c) => c.status === "Complete").length,
    blocked: checksheets.filter((c) => c.status === "Blocked").length,
    pending: checksheets.filter((c) => c.pending).length,
    punchAOpen: punch.filter((p) => p.category === "A" && p.status === "Open").length,
    punchBOpen: punch.filter((p) => p.category === "B" && p.status === "Open").length,
  }
}

/**
 * A system id from another panel, read the CMS's way: a sub-system code ("21-01"), the
 * register's sub-system label ("21-01 Liquid Pump Module A"), or a system name ("21 Liquid Pumping").
 */
export function scopeForSystem(id: string, subsystems: CmsSubsystem[]): Scope | null {
  const text = id.trim()
  const code = text.split(" ")[0]!
  if (subsystems.some((s) => s.subsystem === code && (text === code || text === `${s.subsystem} ${s.name}`))) return { kind: "subsystem", id: code }
  const system = subsystems.find((s) => s.system.toLowerCase() === text.toLowerCase() || s.system.split(" ")[0] === text)
  return system ? { kind: "system", id: system.system } : null
}

export const outstanding = (c: CmsChecksheetRow) => c.status !== "Complete"
