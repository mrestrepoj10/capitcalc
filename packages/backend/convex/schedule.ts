// Primavera (UC2), a live source app. Touches only schedule_* tables (and its own sessions).
// The current schedule takes native progress updates: actual dates and physical percent complete,
// with the status they imply. There is no scheduling engine here: an update never moves another
// activity's dates, as in P6 until the planner reschedules. The baseline and the prepared what-if
// are read-only projects.
import { v } from "convex/values"

import type { Doc } from "./_generated/dataModel"
import { mutation, query, type QueryCtx } from "./_generated/server"
import { authorize, fail, requireServer, serverArgs, sessionArgs } from "./access"

const APP = "schedule"
const DAY = /^\d{4}-\d{2}-\d{2}$/

export const me = query({
  args: sessionArgs,
  handler: async (ctx, args) => {
    const session = await authorize(ctx, APP, args)
    return { persona: session.persona, displayName: session.displayName, canUpdate: session.can("submit") }
  },
})

const strip = <T extends { _id: unknown; _creationTime: unknown }>({ _id, _creationTime, ...rest }: T) => rest

/** The three projects, the WBS and every activity of the current schedule with the read-only projects' dates beside it. */
export const overview = query({
  args: sessionArgs,
  handler: async (ctx, args) => {
    await authorize(ctx, APP, args)
    const [projects, wbs, activities, versions] = await Promise.all([
      ctx.db.query("schedule_projects").collect(),
      ctx.db.query("schedule_wbs").collect(),
      ctx.db.query("schedule_activities").collect(),
      ctx.db.query("schedule_versions").collect(),
    ])
    const datesOf = (version: "baseline" | "S1") =>
      Object.fromEntries(versions.filter((r) => r.version === version).map((r) => [r.activityId, { start: r.start, finish: r.finish, totalFloat: r.totalFloat, critical: r.critical }]))
    return {
      projects: projects.map(strip),
      wbs: wbs.map(strip).sort((a, b) => a.seq - b.seq),
      // The grid's columns and the Gantt's bars; the detail tabs ask for the rest of one activity.
      activities: activities.map((a) => ({
        activityId: a.activityId,
        name: a.name,
        wbs: a.wbs,
        type: a.type,
        status: a.status,
        percentComplete: a.percentComplete,
        originalDuration: a.originalDuration,
        remainingDuration: a.remainingDuration,
        plannedStart: a.plannedStart,
        plannedFinish: a.plannedFinish,
        actualStart: a.actualStart,
        actualFinish: a.actualFinish,
        remainingStart: a.remainingStart,
        remainingFinish: a.remainingFinish,
        totalFloat: a.totalFloat,
        critical: a.critical,
        subsystem: a.codes.SUB?.value ?? null,
        workPack: a.workPack,
      })),
      versions: { baseline: datesOf("baseline"), S1: datesOf("S1") },
    }
  },
})

async function activityRow(ctx: QueryCtx, activityId: string): Promise<Doc<"schedule_activities">> {
  const row = await ctx.db
    .query("schedule_activities")
    .withIndex("by_activity", (q) => q.eq("activityId", activityId))
    .first()
  return row ?? fail("not_found", `no activity ${activityId} in the current schedule`)
}

/** One activity in full: its codes, relationships both ways, link to the model, its dates in each project, and its update log. */
export const activity = query({
  args: { ...sessionArgs, activityId: v.string() },
  handler: async (ctx, args) => {
    await authorize(ctx, APP, args)
    const row = await activityRow(ctx, args.activityId)
    const all = await ctx.db.query("schedule_activities").collect()
    const named = new Map(all.map((a) => [a.activityId, a]))
    const relation = (id: string) => {
      const other = named.get(id)!
      return { name: other.name, status: other.status, critical: other.critical, totalFloat: other.totalFloat, start: other.actualStart ?? other.remainingStart ?? other.plannedStart, finish: other.actualFinish ?? other.remainingFinish ?? other.plannedFinish }
    }
    const successors = all.flatMap((a) => a.predecessors.filter((p) => p.activityId === row.activityId).map((p) => ({ activityId: a.activityId, type: p.type, lag: p.lag, ...relation(a.activityId) })))
    const versions = await Promise.all(
      (["baseline", "S1"] as const).map(async (version) => {
        const r = await ctx.db
          .query("schedule_versions")
          .withIndex("by_version", (q) => q.eq("version", version).eq("activityId", row.activityId))
          .first()
        return r && { version, start: r.start, finish: r.finish, totalFloat: r.totalFloat, critical: r.critical, constraint: r.constraint }
      })
    )
    const log = await ctx.db
      .query("schedule_log")
      .withIndex("by_activity", (q) => q.eq("activityId", row.activityId))
      .order("desc")
      .take(50)
    return {
      ...strip(row),
      predecessors: row.predecessors.map((p) => ({ ...p, ...relation(p.activityId) })),
      successors,
      versions: versions.filter((x) => x !== null),
      log: log.map(({ _id, _creationTime, before, ...entry }) => entry),
    }
  },
})

/** The activities a tag is linked to, or null when the relationship index links it to none. */
export const tagActivities = query({
  args: { ...sessionArgs, tag: v.string() },
  handler: async (ctx, args) => {
    await authorize(ctx, APP, args)
    const row = await ctx.db
      .query("schedule_tags")
      .withIndex("by_tag", (q) => q.eq("tag", args.tag))
      .first()
    return row ? row.activities : null
  },
})

const nullableDay = v.union(v.string(), v.null())

/**
 * Record progress on an activity of the current schedule: its actual start and finish and its
 * physical percent complete. The status follows from the actual dates. An actual date cannot be
 * after the data date, a finish needs a start, and 100% needs a finish. Nothing else moves.
 */
export const update = mutation({
  args: { ...sessionArgs, activityId: v.string(), actualStart: nullableDay, actualFinish: nullableDay, percentComplete: v.number() },
  handler: async (ctx, { activityId, actualStart, actualFinish, percentComplete, ...auth }) => {
    const session = await authorize(ctx, APP, auth, "submit")
    const row = await activityRow(ctx, activityId)
    const project = (await ctx.db.query("schedule_projects").collect()).find((p) => p.version === "current")!
    for (const d of [actualStart, actualFinish]) if (d !== null && (!DAY.test(d) || Number.isNaN(Date.parse(d)))) fail("invalid", `${d} is not a date`)
    if (actualStart && actualStart > project.dataDate) fail("invalid", `an actual start cannot be after the data date ${project.dataDate}`)
    if (actualFinish && actualFinish > project.dataDate) fail("invalid", `an actual finish cannot be after the data date ${project.dataDate}`)
    if (actualFinish && !actualStart) fail("invalid", "an activity needs an actual start before it can finish")
    if (actualStart && actualFinish && actualFinish < actualStart) fail("invalid", "the actual finish is before the actual start")
    if (!Number.isInteger(percentComplete) || percentComplete < 0 || percentComplete > 100) fail("invalid", "percent complete is a whole number from 0 to 100")
    if (actualFinish && percentComplete !== 100) fail("invalid", "a finished activity is 100% complete")
    if (!actualFinish && percentComplete === 100) fail("invalid", "set the actual finish to mark it 100% complete")
    if (!actualStart && percentComplete !== 0) fail("invalid", "an activity that has not started is 0% complete")

    const before = {
      status: row.status,
      percentComplete: row.percentComplete,
      actualStart: row.actualStart,
      actualFinish: row.actualFinish,
      remainingDuration: row.remainingDuration,
      remainingStart: row.remainingStart,
      remainingFinish: row.remainingFinish,
    }
    const status = actualFinish ? "Completed" : actualStart ? "In Progress" : "Not Started"
    const after = {
      ...before,
      status,
      percentComplete,
      actualStart,
      actualFinish,
      // A finished activity has no remaining work; otherwise the remaining dates wait for the next schedule run.
      ...(status === "Completed" ? { remainingDuration: 0, remainingStart: null, remainingFinish: null } : {}),
    } as typeof before
    const changes = (Object.keys(before) as Array<keyof typeof before>).filter((k) => before[k] !== after[k]).map((field) => ({ field, from: before[field], to: after[field] }))
    if (!changes.length) return { changed: false, status }
    await ctx.db.patch(row._id, after)
    await ctx.db.insert("schedule_log", { activityId, at: Date.now(), actor: session.displayName, persona: session.persona, changes, before })
    return { changed: true, status }
  },
})

/** Changes whenever the schedule changes; the app polls it to refresh open windows. */
export const version = query({
  args: sessionArgs,
  handler: async (ctx, args) => {
    await authorize(ctx, APP, args)
    const latest = await ctx.db.query("schedule_log").withIndex("by_at").order("desc").first()
    return latest ? `${latest.at}:${latest._id}` : "seed"
  },
})

/**
 * Back to the seed, for the workspace's reset: every update is undone newest first from the
 * values it logged, which ends at the seed, then the log goes (the seed has none). At the seed it
 * changes nothing. Only the schedule server calls it, with its key and no session.
 */
export const reset = mutation({
  args: serverArgs,
  handler: async (ctx, { key }) => {
    await requireServer(APP, key)
    const log = await ctx.db.query("schedule_log").withIndex("by_at").order("desc").collect()
    const undone = new Set<string>()
    for (const entry of log) {
      const row = await activityRow(ctx, entry.activityId)
      await ctx.db.patch(row._id, entry.before)
      undone.add(entry.activityId)
      await ctx.db.delete(entry._id)
    }
    return {
      changed: log.length > 0,
      detail: log.length ? `${log.length} ${log.length === 1 ? "update" : "updates"} on ${undone.size} ${undone.size === 1 ? "activity" : "activities"} undone` : "already at seed",
    }
  },
})
