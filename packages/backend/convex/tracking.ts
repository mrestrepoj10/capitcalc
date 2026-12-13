// Material tracking (UC4), a derived panel. Touches only tracking_* tables (and its own
// sessions). The material statuses are the tracking rules the app's server runs over the feeds;
// what lives here is the coordination around them (RFP 3.5 steps 5 and 6): a constraint escalated
// to procurement, expediting and engineering, and the mitigation agreed for it. Neither changes a
// source record, a material's acceptance or its document clearance.
import { v } from "convex/values"

import { mutation, query } from "./_generated/server"
import { authorize, fail, requireServer, serverArgs, sessionArgs } from "./access"
import { mitigation } from "./schema"

const APP = "tracking"

export const me = query({
  args: sessionArgs,
  handler: async (ctx, args) => {
    const session = await authorize(ctx, APP, args)
    return { persona: session.persona, displayName: session.displayName, canEscalate: session.can("submit"), canDecide: session.can("approve") }
  },
})

/** Every escalation, newest first. Everyone who can read sees who raised it and who agreed what. */
export const escalations = query({
  args: sessionArgs,
  handler: async (ctx, args) => {
    await authorize(ctx, APP, args)
    const rows = await ctx.db.query("tracking_escalations").withIndex("by_at").order("desc").take(500)
    return rows.map(({ _creationTime, ...rest }) => rest)
  },
})

/** Escalate a material's constraint. The app's server built it from the derived status; one open escalation per material. */
export const escalate = mutation({
  args: {
    ...sessionArgs,
    materialId: v.string(),
    tag: v.string(),
    po: v.string(),
    subsystem: v.string(),
    riskStatus: v.string(),
    constraint: v.string(),
    requiredOnSite: v.string(),
    forecastOnSite: v.union(v.string(), v.null()),
    daysLate: v.union(v.number(), v.null()),
    activity: v.string(),
    activityName: v.string(),
    stakeholders: v.array(v.string()),
    comment: v.optional(v.string()),
  },
  handler: async (ctx, { key, session: token, comment, ...escalation }) => {
    const session = await authorize(ctx, APP, { key, session: token }, "submit")
    const open = await ctx.db
      .query("tracking_escalations")
      .withIndex("by_material", (q) => q.eq("materialId", escalation.materialId).eq("status", "open"))
      .first()
    if (open) return fail("conflict", `${escalation.tag} is already escalated and waiting for an agreed mitigation`)
    const id = await ctx.db.insert("tracking_escalations", {
      ...escalation,
      comment: comment?.trim().slice(0, 500) || null,
      status: "open",
      raisedBy: session.persona,
      raisedByName: session.displayName,
      at: Date.now(),
      mitigation: null,
      decidedBy: null,
      decidedByName: null,
      decidedAt: null,
      decisionComment: null,
    })
    return { id, status: "open" as const }
  },
})

/** Record the mitigation agreed with the stakeholders. Only an approver, and never on an escalation they raised. */
export const agree = mutation({
  args: { ...sessionArgs, escalationId: v.id("tracking_escalations"), mitigation, comment: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const session = await authorize(ctx, APP, args, "approve")
    const row = (await ctx.db.get(args.escalationId)) ?? fail("not_found", "no such escalation")
    if (row.status !== "open") return fail("conflict", "a mitigation is already agreed for this escalation")
    if (row.raisedBy === session.persona) return fail("forbidden", "you raised this escalation; another approver must agree its mitigation")
    const now = Date.now()
    await ctx.db.patch(row._id, {
      status: "agreed",
      mitigation: args.mitigation,
      decidedBy: session.persona,
      decidedByName: session.displayName,
      decidedAt: now,
      at: now,
      decisionComment: args.comment?.trim().slice(0, 500) || null,
    })
    return { status: "agreed" as const }
  },
})

/**
 * Back to the seed, for the workspace's reset: the seed holds no escalation, so every escalation
 * and agreed mitigation goes. At the seed it changes nothing. Only the tracking server calls it,
 * with its key and no session.
 */
export const reset = mutation({
  args: serverArgs,
  handler: async (ctx, { key }) => {
    await requireServer(APP, key)
    const rows = await ctx.db.query("tracking_escalations").collect()
    for (const row of rows) await ctx.db.delete(row._id)
    return {
      changed: rows.length > 0,
      detail: rows.length ? `${rows.length} ${rows.length === 1 ? "escalation" : "escalations"} removed` : "already at seed",
    }
  },
})
