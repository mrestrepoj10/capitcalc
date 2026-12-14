// Validation findings (UC3), a derived panel. Touches only findings_* tables (and its own
// sessions). The findings themselves are computed by the app's server from the seed's sources;
// what lives here is the review of a finding (a proposed validated value and the decision on it),
// the notification of a source owner, and the log of on-demand runs. Nothing here writes a source
// system: the register changes only through its own approval workflow, the P&ID only through the
// engineering company that owns it (RFP 3.4 steps 5 to 7).
import { v } from "convex/values"

import { mutation, query } from "./_generated/server"
import { authorize, fail, requireServer, serverArgs, sessionArgs } from "./access"
import { value } from "./schema"

const APP = "findings"

export const me = query({
  args: sessionArgs,
  handler: async (ctx, args) => {
    const session = await authorize(ctx, APP, args)
    return { persona: session.persona, displayName: session.displayName, canPropose: session.can("submit"), canApprove: session.can("approve") }
  },
})

/** Every review, newest first. Everyone who can read sees who proposed and who decided. */
export const reviews = query({
  args: sessionArgs,
  handler: async (ctx, args) => {
    await authorize(ctx, APP, args)
    const rows = await ctx.db.query("findings_reviews").withIndex("by_at").order("desc").take(500)
    return rows.map(({ _creationTime, ...rest }) => rest)
  },
})

/** Propose one source's value as the validated value for a finding. The app's server checked it is the finding's. */
export const propose = mutation({
  args: {
    ...sessionArgs,
    findingId: v.string(),
    run: v.string(),
    tag: v.string(),
    attribute: v.string(),
    label: v.string(),
    unit: v.union(v.string(), v.null()),
    value,
    source: v.union(v.literal("register"), v.literal("datasheet"), v.literal("pid")),
    record: v.union(v.string(), v.null()),
    revision: v.union(v.string(), v.null()),
    comment: v.optional(v.string()),
  },
  handler: async (ctx, { key, session: token, comment, ...proposal }) => {
    const session = await authorize(ctx, APP, { key, session: token }, "submit")
    if (proposal.value === null) return fail("invalid", "a blank cannot be proposed as the validated value")
    for (const status of ["proposed", "approved"] as const) {
      const open = await ctx.db
        .query("findings_reviews")
        .withIndex("by_finding", (q) => q.eq("findingId", proposal.findingId).eq("status", status))
        .first()
      if (open) return fail("conflict", status === "proposed" ? "this finding already has a value waiting for a decision" : "this finding already has a validated value")
    }
    const id = await ctx.db.insert("findings_reviews", {
      ...proposal,
      comment: comment?.trim().slice(0, 500) || null,
      status: "proposed",
      proposedBy: session.persona,
      proposedByName: session.displayName,
      at: Date.now(),
      decidedBy: null,
      decidedByName: null,
      decidedAt: null,
      decisionComment: null,
    })
    return { id, status: "proposed" as const }
  },
})

/** Approve or reject a proposal. Only an approver, and never the one who proposed it. */
export const decide = mutation({
  args: {
    ...sessionArgs,
    reviewId: v.id("findings_reviews"),
    decision: v.union(v.literal("approve"), v.literal("reject")),
    comment: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const session = await authorize(ctx, APP, args, "approve")
    const review = (await ctx.db.get(args.reviewId)) ?? fail("not_found", "no such proposal")
    if (review.status !== "proposed") return fail("conflict", `this proposal was already ${review.status}`)
    if (review.proposedBy === session.persona) return fail("forbidden", `you proposed this value; another approver must decide it`)
    const now = Date.now()
    const status = args.decision === "approve" ? "approved" : "rejected"
    await ctx.db.patch(review._id, {
      status,
      decidedBy: session.persona,
      decidedByName: session.displayName,
      decidedAt: now,
      at: now,
      decisionComment: args.comment?.trim().slice(0, 500) || null,
    })
    return { status }
  },
})

/** Every notification sent, newest first. */
export const notifications = query({
  args: sessionArgs,
  handler: async (ctx, args) => {
    await authorize(ctx, APP, args)
    const rows = await ctx.db.query("findings_notifications").withIndex("by_at").order("desc").take(200)
    return rows.map(({ _creationTime, ...rest }) => rest)
  },
})

/**
 * Notify the owner of the P&ID database of a discrepancy (RFP 3.4 step 6). The app's server built
 * the content from the run and the approved review; one notification per finding.
 */
export const notify = mutation({
  args: {
    ...sessionArgs,
    findingId: v.string(),
    tag: v.string(),
    attribute: v.string(),
    label: v.string(),
    unit: v.union(v.string(), v.null()),
    value,
    basis: v.object({ document: v.string(), revision: v.string() }),
    pid: v.object({ drawing: v.string(), revision: v.union(v.string(), v.null()), value }),
    to: v.string(),
    request: v.string(),
  },
  handler: async (ctx, { key, session: token, ...notification }) => {
    const session = await authorize(ctx, APP, { key, session: token }, "submit")
    const sent = await ctx.db
      .query("findings_notifications")
      .withIndex("by_finding", (q) => q.eq("findingId", notification.findingId))
      .first()
    if (sent) return fail("conflict", `${sent.to} was already notified of this discrepancy`)
    const id = await ctx.db.insert("findings_notifications", { ...notification, sentBy: session.persona, sentByName: session.displayName, at: Date.now() })
    return { id }
  },
})

/** The on-demand runs, oldest first; run 1, the seed's nightly run, is not stored. */
export const runs = query({
  args: sessionArgs,
  handler: async (ctx, args) => {
    await authorize(ctx, APP, args)
    const rows = await ctx.db.query("findings_runs").withIndex("by_number").collect()
    return rows.map(({ _id, _creationTime, ...rest }) => rest)
  },
})

const sourceValue = v.object({ system: v.string(), record: v.union(v.string(), v.null()), revision: v.union(v.string(), v.null()), value })

/**
 * Record an on-demand run the app's server computed from the sources' exports. Engineers and
 * approvers may run; a reviewer may not. `previous` is the run it was compared with: if another
 * run was recorded since, this one is refused and the caller runs again.
 */
export const recordRun = mutation({
  args: {
    ...sessionArgs,
    previous: v.number(),
    sources: v.object({
      register: v.object({ version: v.string(), values: v.array(v.object({ objectId: v.string(), key: v.string(), value })) }),
      pid: v.object({ version: v.string(), values: v.array(v.object({ tag: v.string(), key: v.string(), value })) }),
    }),
    findings: v.number(),
    resolved: v.array(
      v.object({
        findingId: v.string(),
        tag: v.string(),
        title: v.string(),
        label: v.union(v.string(), v.null()),
        unit: v.union(v.string(), v.null()),
        before: v.array(sourceValue),
        after: v.array(sourceValue),
        by: v.array(v.object({ system: v.string(), version: v.string() })),
      })
    ),
    raised: v.array(v.string()),
  },
  handler: async (ctx, { key, session: token, previous, ...run }) => {
    const session = await authorize(ctx, APP, { key, session: token }, "submit")
    const latest = (await ctx.db.query("findings_runs").withIndex("by_number").order("desc").first())?.number ?? 1
    if (latest !== previous) return fail("conflict", `run ${latest} finished meanwhile; run again to compare with it`)
    const number = latest + 1
    await ctx.db.insert("findings_runs", { ...run, number, at: Date.now(), by: session.persona, byName: session.displayName })
    return { number }
  },
})

/**
 * Back to the seed, for the workspace's reset: the seed holds no review, notification or
 * on-demand run, so every one goes and the nightly run is current again. At the seed it finds
 * nothing and changes nothing. Only the findings server calls it, with its key and no session.
 */
export const reset = mutation({
  args: serverArgs,
  handler: async (ctx, { key }) => {
    await requireServer(APP, key)
    const counts: Array<[number, string]> = []
    for (const [table, noun] of [
      ["findings_reviews", "review"],
      ["findings_notifications", "notification"],
      ["findings_runs", "run"],
    ] as const) {
      const rows = await ctx.db.query(table).collect()
      for (const row of rows) await ctx.db.delete(row._id)
      if (rows.length) counts.push([rows.length, noun])
    }
    return {
      changed: counts.length > 0,
      detail: counts.length ? `${counts.map(([n, noun]) => `${n} ${noun}${n === 1 ? "" : "s"}`).join(", ")} removed` : "already at seed",
    }
  },
})
