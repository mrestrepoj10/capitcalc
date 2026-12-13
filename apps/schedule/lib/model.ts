import type { ScheduleOverview, ScheduleRow, ScheduleWbsRow } from "@capitcalc/backend/types"
import { finishOf, startOf } from "@capitcalc/seed/xer"

/** The project open in the grid: the live schedule, or one of the two read-only projects. */
export type Project = "current" | "baseline" | "S1"

export const PROJECTS: Array<{ value: Project; label: string }> = [
  { value: "current", label: "Current schedule" },
  { value: "baseline", label: "Baseline" },
  { value: "S1", label: "What-if S1" },
]

/** An activity's dates as the open project shows them. */
export type Shown = {
  start: string
  finish: string
  /** P6 marks an actual date with " A". */
  startActual: boolean
  finishActual: boolean
  float: number | null
  critical: boolean
  /** A read-only project whose dates differ from the current schedule's. */
  differs: boolean
  /** The current schedule's dates, drawn as a ghost under a read-only project's bar. */
  ghost: { start: string; finish: string } | null
}

export function shown(row: ScheduleRow, project: Project, versions: ScheduleOverview["versions"]): Shown {
  const start = startOf(row)
  const finish = finishOf(row)
  const v = project === "current" ? undefined : versions[project][row.activityId]
  if (!v) return { start, finish, startActual: !!row.actualStart, finishActual: !!row.actualFinish, float: row.totalFloat, critical: row.critical, differs: false, ghost: null }
  // The what-if shares the current data date, so a date it keeps from the current actuals is actual there too.
  return {
    start: v.start,
    finish: v.finish,
    startActual: project === "S1" && row.actualStart === v.start,
    finishActual: project === "S1" && row.actualFinish === v.finish,
    float: v.totalFloat,
    critical: v.critical,
    differs: v.start !== start || v.finish !== finish,
    ghost: { start, finish },
  }
}

export type WbsSummary = { start: string; finish: string; blStart: string | null; blFinish: string | null; count: number }

export type FlatRow =
  | { kind: "wbs"; key: string; wbs: ScheduleWbsRow; depth: number; collapsed: boolean; summary: WbsSummary }
  | { kind: "activity"; key: string; row: ScheduleRow; depth: number; shown: Shown }

/** The WBS tree and each node's activities, in the current schedule's start order. */
export type Tree = { roots: ScheduleWbsRow[]; children: Map<string, ScheduleWbsRow[]>; activities: Map<string, ScheduleRow[]>; byId: Map<string, ScheduleRow> }

export function buildTree(overview: ScheduleOverview): Tree {
  const byWbsId = new Map(overview.wbs.map((w) => [w.wbsId, w]))
  const children = new Map<string, ScheduleWbsRow[]>()
  const roots: ScheduleWbsRow[] = []
  for (const w of overview.wbs) {
    const parent = w.parent ? byWbsId.get(w.parent) : undefined
    if (!parent) roots.push(w)
    else children.set(parent.code, [...(children.get(parent.code) ?? []), w])
  }
  const activities = new Map<string, ScheduleRow[]>()
  for (const a of overview.activities) activities.set(a.wbs, [...(activities.get(a.wbs) ?? []), a])
  for (const list of activities.values()) list.sort((a, b) => startOf(a).localeCompare(startOf(b)) || a.activityId.localeCompare(b.activityId))
  const bySeq = (a: ScheduleWbsRow, b: ScheduleWbsRow) => a.seq - b.seq
  roots.sort(bySeq)
  for (const list of children.values()) list.sort(bySeq)
  return { roots, children, activities, byId: new Map(overview.activities.map((a) => [a.activityId, a])) }
}

const min = (a: string | null, b: string | null) => (a === null ? b : b === null ? a : a < b ? a : b)
const max = (a: string | null, b: string | null) => (a === null ? b : b === null ? a : a > b ? a : b)

/**
 * The rows the grid and the Gantt draw, in one order: WBS bands (only those holding a matching
 * activity) with their activities beneath, collapsed bands hiding their subtree.
 */
export function flatten(tree: Tree, overview: ScheduleOverview, project: Project, keep: (row: ScheduleRow, s: Shown) => boolean, collapsed: ReadonlySet<string>): FlatRow[] {
  const out: FlatRow[] = []
  const visit = (node: ScheduleWbsRow, depth: number, hidden: boolean): WbsSummary | null => {
    const at = out.length
    const isCollapsed = collapsed.has(node.code)
    const inner = hidden || isCollapsed
    const acc: { summary: WbsSummary | null } = { summary: null }
    const add = (s: WbsSummary) => {
      const t = acc.summary
      acc.summary = t
        ? { start: min(t.start, s.start)!, finish: max(t.finish, s.finish)!, blStart: min(t.blStart, s.blStart), blFinish: max(t.blFinish, s.blFinish), count: t.count + s.count }
        : s
    }
    const rows: FlatRow[] = []
    for (const row of tree.activities.get(node.code) ?? []) {
      const s = shown(row, project, overview.versions)
      if (!keep(row, s)) continue
      const bl = overview.versions.baseline[row.activityId]
      add({ start: s.start, finish: s.finish, blStart: bl?.start ?? null, blFinish: bl?.finish ?? null, count: 1 })
      if (!inner) rows.push({ kind: "activity", key: row.activityId, row, depth: depth + 1, shown: s })
    }
    out.push(...rows)
    for (const child of tree.children.get(node.code) ?? []) {
      const s = visit(child, depth + 1, inner)
      if (s) add(s)
    }
    const summary = acc.summary
    if (!summary) {
      out.length = at
      return null
    }
    if (!hidden) out.splice(at, 0, { kind: "wbs", key: `wbs:${node.code}`, wbs: node, depth, collapsed: isCollapsed, summary })
    return summary
  }
  for (const root of tree.roots) visit(root, 0, false)
  return out
}

/** The WBS codes above an activity, so opening it can expand them. */
export function ancestors(wbs: string): string[] {
  const parts = wbs.split(".")
  return parts.map((_, i) => parts.slice(0, i + 1).join("."))
}
