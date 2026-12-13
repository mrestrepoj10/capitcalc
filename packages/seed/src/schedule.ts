// The Primavera seed (UC2): the current schedule, its baseline and the prepared what-if, read
// from the model's XER exports, and each activity's link to tags and model objects from the
// relationship index. Pure; no IO.
import type { ActivityLinks, Schedule } from "./model.ts"
import type { ScheduleActivity, ScheduleProject, ScheduleTag, ScheduleVersion, ScheduleVersionDates, ScheduleWbs } from "./seed.ts"
import { finishOf, parseXer, readProject, startOf, type XerProject } from "./xer.ts"

export function buildSchedule(input: { xer: Record<ScheduleVersion, string>; links: ActivityLinks; schedule: Schedule }) {
  const projects = Object.fromEntries(
    (Object.entries(input.xer) as Array<[ScheduleVersion, string]>).map(([version, text]) => [version, readProject(parseXer(text))])
  ) as Record<ScheduleVersion, XerProject>
  const current = projects.current

  // The versions share one network: the same activities, WBS and relationships. Only dates,
  // float, the critical flag and constraints may differ, which is all a version row keeps.
  // WBS codes start with the project's own id, which each version has; the project node's name differs too.
  const local = (p: XerProject, code: string) => code.slice(p.shortName.length)
  const shape = (p: XerProject) =>
    JSON.stringify([
      p.wbs.filter((w) => w.parent).map((w) => [local(p, w.code), w.name]),
      p.activities.map((a) => [a.activityId, a.name, local(p, a.wbs), a.type, a.predecessors]),
    ])
  for (const version of ["baseline", "S1"] as const) {
    if (shape(projects[version]) !== shape(current)) throw new Error(`the ${version} XER is not the same network as the current schedule`)
  }

  const linkOf = new Map(input.links.links.map((l) => [l.activity, l]))
  const activities = current.activities.map((a): ScheduleActivity => {
    const l = linkOf.get(a.activityId)
    if (!l) throw new Error(`activity-links.json has no link for ${a.activityId}`)
    return {
      ...a,
      link: {
        relation: l.relation,
        scope: l.scope,
        subsystem: l.subsystem,
        workPack: l.work_pack,
        tags: l.scope === "work_pack" ? l.tags : [],
        modelObjects: l.model_objects,
        provenance: l.provenance,
        method: l.method,
        confidence: l.confidence,
        cardinality: l.cardinality,
        status: l.status,
      },
    }
  })
  if (linkOf.size !== activities.length) throw new Error("activity-links.json links an activity the schedule does not hold")

  const versions: ScheduleVersionDates[] = (["baseline", "S1"] as const).flatMap((version) =>
    projects[version].activities.map((a) => ({
      version,
      activityId: a.activityId,
      start: startOf(a),
      finish: finishOf(a),
      totalFloat: a.totalFloat,
      critical: a.critical,
      constraint: a.constraint,
    }))
  )

  const scenario = input.schedule.scenarios.find((s) => s.id === "S1")
  if (!scenario) throw new Error("schedule.json has no scenario S1")
  const describe: Record<ScheduleVersion, { title: string; basis: string }> = {
    current: { title: "Current schedule", basis: "The live project: progress is updated here" },
    baseline: { title: "Project baseline", basis: `The approved baseline, as calculated on ${projects.baseline.dataDate}` },
    S1: { title: scenario.title, basis: `${scenario.basis}. ${scenario.status}` },
  }
  const projectRows: ScheduleProject[] = (["current", "baseline", "S1"] as const).map((version) => ({
    version,
    shortName: projects[version].shortName,
    name: projects[version].name,
    dataDate: projects[version].dataDate,
    finish: projects[version].finish,
    ...describe[version],
    readOnly: version !== "current",
  }))

  const wbs: ScheduleWbs[] = current.wbs
  const known = new Set(activities.map((a) => a.activityId))
  const tags: ScheduleTag[] = Object.entries(input.links.activities_by_tag).map(([tag, list]) => {
    for (const id of list) if (!known.has(id)) throw new Error(`activity-links.json links ${tag} to ${id}, which the schedule does not hold`)
    return { tag, activities: list }
  })

  return { projects: projectRows, wbs, activities, versions, tags }
}
