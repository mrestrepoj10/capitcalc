// Reads a Primavera P6 XER export: tab-separated tables, each a %T line, a %F line of field
// names and %R rows. Pure; no IO. Only the tables a schedule panel shows are typed here.

export type XerTables = Record<string, Array<Record<string, string>>>

export function parseXer(text: string): XerTables {
  const tables: XerTables = {}
  let rows: Array<Record<string, string>> | null = null
  let fields: string[] = []
  for (const raw of text.split("\n")) {
    const line = raw.replace(/\r$/, "")
    const [kind, ...cells] = line.split("\t")
    if (kind === "%T") tables[cells[0]!] = rows = []
    else if (kind === "%F") fields = cells
    else if (kind === "%R") {
      if (!rows) throw new Error("XER row before any table")
      rows.push(Object.fromEntries(fields.map((f, i) => [f, cells[i] ?? ""])))
    }
  }
  for (const table of ["PROJECT", "PROJWBS", "TASK", "TASKPRED", "CALENDAR", "ACTVTYPE", "ACTVCODE", "TASKACTV", "UDFTYPE", "UDFVALUE"]) {
    if (!tables[table]) throw new Error(`the XER has no ${table} table`)
  }
  return tables
}

export type ActivityType = "Task Dependent" | "Start Milestone" | "Finish Milestone"
export type ActivityStatus = "Not Started" | "In Progress" | "Completed"
export type RelationType = "FS" | "SS" | "FF" | "SF"

export interface XerActivity {
  activityId: string
  name: string
  /** P6 WBS code: the short names from the project node down, joined by the project's separator. */
  wbs: string
  type: ActivityType
  calendar: string
  status: ActivityStatus
  percentComplete: number
  /** Days on the activity's calendar. */
  originalDuration: number
  remainingDuration: number
  /** P6 Planned (target) dates. */
  plannedStart: string
  plannedFinish: string
  actualStart: string | null
  actualFinish: string | null
  /** P6 Remaining Early Start and Finish: the forecast of the work still to do. */
  remainingStart: string | null
  remainingFinish: string | null
  lateStart: string | null
  lateFinish: string | null
  totalFloat: number | null
  freeFloat: number | null
  /** P6's own flag: total float of zero or less. */
  critical: boolean
  constraint: { type: string; date: string } | null
  codes: Record<string, { value: string; description: string }>
  /** User fields. */
  vessel: string | null
  workArea: string | null
  workPack: string | null
  predecessors: Array<{ activityId: string; type: RelationType; lag: number }>
}

export interface XerWbs {
  wbsId: string
  code: string
  shortName: string
  name: string
  parent: string | null
  seq: number
}

export interface XerProject {
  shortName: string
  name: string
  /** The date the schedule was last calculated to. */
  dataDate: string
  finish: string
  wbs: XerWbs[]
  activities: XerActivity[]
}

const TYPE: Record<string, ActivityType> = { TT_Task: "Task Dependent", TT_Mile: "Start Milestone", TT_FinMile: "Finish Milestone" }
const STATUS: Record<string, ActivityStatus> = { TK_NotStart: "Not Started", TK_Active: "In Progress", TK_Complete: "Completed" }
const RELATION: Record<string, RelationType> = { PR_FS: "FS", PR_SS: "SS", PR_FF: "FF", PR_SF: "SF" }
const CONSTRAINT: Record<string, string> = {
  CS_MSO: "Start On",
  CS_MSOA: "Start On or After",
  CS_MSOB: "Start On or Before",
  CS_MEO: "Finish On",
  CS_MEOA: "Finish On or After",
  CS_MEOB: "Finish On or Before",
  CS_ALAP: "As Late As Possible",
  CS_MANDSTART: "Mandatory Start",
  CS_MANDFIN: "Mandatory Finish",
}

const day = (value: string | undefined) => (value ? value.slice(0, 10) : null)
const need = <T>(value: T | undefined, what: string): T => {
  if (value === undefined) throw new Error(`XER: unknown ${what}`)
  return value
}

/** One P6 project from its XER tables. Hours become days on each calendar's hours per day. */
export function readProject(t: XerTables): XerProject {
  const project = need(t.PROJECT![0], "project")
  const sep = project.name_sep_char || "."
  const hoursPerDay = new Map(t.CALENDAR!.map((c) => [c.clndr_id!, Number(c.day_hr_cnt) || 8]))
  const calendarName = new Map(t.CALENDAR!.map((c) => [c.clndr_id!, c.clndr_name!]))

  const wbsRows = new Map(t.PROJWBS!.map((w) => [w.wbs_id!, w]))
  const root = t.PROJWBS!.find((w) => w.proj_node_flag === "Y")
  const codeOf = (id: string): string => {
    const w = need(wbsRows.get(id), `WBS ${id}`)
    if (w === root || !w.parent_wbs_id) return w.wbs_short_name!
    return `${codeOf(w.parent_wbs_id)}${sep}${w.wbs_short_name}`
  }
  const wbs: XerWbs[] = t.PROJWBS!.map((w) => ({
    wbsId: w.wbs_id!,
    code: codeOf(w.wbs_id!),
    shortName: w.wbs_short_name!,
    name: w.wbs_name!,
    parent: w.parent_wbs_id || null,
    seq: Number(w.seq_num),
  }))
  const wbsCode = new Map(wbs.map((w) => [w.wbsId, w.code]))

  const codeType = new Map(t.ACTVTYPE!.map((a) => [a.actv_code_type_id!, a.actv_code_type!]))
  const codeValue = new Map(t.ACTVCODE!.map((c) => [c.actv_code_id!, { value: c.short_name!, description: c.actv_code_name! }]))
  const codesOf = new Map<string, XerActivity["codes"]>()
  for (const a of t.TASKACTV!) {
    const codes = codesOf.get(a.task_id!) ?? {}
    codes[need(codeType.get(a.actv_code_type_id!), `code type ${a.actv_code_type_id}`)] = need(codeValue.get(a.actv_code_id!), `code ${a.actv_code_id}`)
    codesOf.set(a.task_id!, codes)
  }
  const udfName = new Map(t.UDFTYPE!.map((u) => [u.udf_type_id!, u.udf_type_label!]))
  const udfOf = new Map<string, Record<string, string>>()
  for (const u of t.UDFVALUE!) {
    const fields = udfOf.get(u.fk_id!) ?? {}
    fields[need(udfName.get(u.udf_type_id!), `user field ${u.udf_type_id}`)] = u.udf_text!
    udfOf.set(u.fk_id!, fields)
  }

  const taskById = new Map(t.TASK!.map((r) => [r.task_id!, r]))
  const predsOf = new Map<string, XerActivity["predecessors"]>()
  for (const p of t.TASKPRED!) {
    const list = predsOf.get(p.task_id!) ?? []
    const succ = need(taskById.get(p.task_id!), `successor ${p.task_id}`)
    list.push({
      activityId: need(taskById.get(p.pred_task_id!), `predecessor ${p.pred_task_id}`).task_code!,
      type: need(RELATION[p.pred_type!], `relationship type ${p.pred_type}`),
      lag: Number(p.lag_hr_cnt) / need(hoursPerDay.get(succ.clndr_id!), `calendar ${succ.clndr_id}`),
    })
    predsOf.set(p.task_id!, list)
  }

  const activities = t.TASK!.map((r): XerActivity => {
    const hours = need(hoursPerDay.get(r.clndr_id!), `calendar ${r.clndr_id}`)
    const days = (h: string | undefined) => (h === undefined || h === "" ? null : Number(h) / hours)
    const status = need(STATUS[r.status_code!], `status ${r.status_code}`)
    const udf = udfOf.get(r.task_id!) ?? {}
    const totalFloat = days(r.total_float_hr_cnt)
    return {
      activityId: r.task_code!,
      name: r.task_name!,
      wbs: need(wbsCode.get(r.wbs_id!), `WBS ${r.wbs_id}`),
      type: need(TYPE[r.task_type!], `activity type ${r.task_type}`),
      calendar: need(calendarName.get(r.clndr_id!), `calendar ${r.clndr_id}`),
      status,
      percentComplete: Number(r.phys_complete_pct) || 0,
      originalDuration: days(r.target_drtn_hr_cnt) ?? 0,
      remainingDuration: days(r.remain_drtn_hr_cnt) ?? 0,
      plannedStart: need(day(r.target_start_date) ?? undefined, `planned start of ${r.task_code}`),
      plannedFinish: need(day(r.target_end_date) ?? undefined, `planned finish of ${r.task_code}`),
      actualStart: day(r.act_start_date),
      actualFinish: day(r.act_end_date),
      remainingStart: status === "Completed" ? null : day(r.early_start_date),
      remainingFinish: status === "Completed" ? null : day(r.early_end_date),
      lateStart: day(r.late_start_date),
      lateFinish: day(r.late_end_date),
      totalFloat,
      freeFloat: days(r.free_float_hr_cnt),
      critical: status !== "Completed" && totalFloat !== null && totalFloat <= 0,
      constraint: r.cstr_type ? { type: need(CONSTRAINT[r.cstr_type], `constraint ${r.cstr_type}`), date: day(r.cstr_date)! } : null,
      codes: codesOf.get(r.task_id!) ?? {},
      vessel: udf.Vessel || null,
      workArea: udf["Work Area"] || null,
      workPack: udf["Work Pack"] || null,
      predecessors: predsOf.get(r.task_id!) ?? [],
    }
  })

  return {
    shortName: project.proj_short_name!,
    name: root?.wbs_name ?? project.proj_short_name!,
    dataDate: need(day(project.last_recalc_date) ?? undefined, "data date"),
    finish: need(day(project.scd_end_date) ?? undefined, "scheduled finish"),
    wbs,
    activities,
  }
}

/**
 * Whether an activity installs the objects of the work pack it links to (the 4D view's
 * installation activity). A survey installs nothing: Primavera codes it STAGE INS, but its VESSEL
 * code is SRV, the resource the XER names "SV Geo Surveyor (Survey vessel)".
 */
export function installsWorkPack(a: { codes: Record<string, { value: string }>; link: { scope: string } }): boolean {
  return a.link.scope === "work_pack" && a.codes.VESSEL?.value !== "SRV"
}

/** P6's Start and Finish columns: the actual date where there is one, else the remaining early date. */
export function startOf(a: { actualStart: string | null; remainingStart: string | null; plannedStart: string }): string {
  return a.actualStart ?? a.remainingStart ?? a.plannedStart
}
export function finishOf(a: { actualFinish: string | null; remainingFinish: string | null; plannedFinish: string }): string {
  return a.actualFinish ?? a.remainingFinish ?? a.plannedFinish
}
