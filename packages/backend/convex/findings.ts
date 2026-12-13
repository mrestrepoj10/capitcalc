// Validation findings (UC3), a derived panel. Touches only findings_* tables (and its own
// sessions). The findings themselves are the validation run the app's server holds; what lives
// here is the review of a finding: a proposed validated value and the decision on it. The
// decision never writes a source system: the register changes only through its own approval
// workflow, the P&ID only through the engineering company that owns it (RFP 3.4 steps 5 and 6).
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

/**
 * Back to the seed, for the workspace's reset: the seed holds no review, so every proposal and
 * decision goes. At the seed it finds nothing and changes nothing. Only the findings server
 * calls it, with its key and no session.
 */
export const reset = mutation({
  args: serverArgs,
  handler: async (ctx, { key }) => {
    await requireServer(APP, key)
    const reviews = await ctx.db.query("findings_reviews").collect()
    for (const review of reviews) await ctx.db.delete(review._id)
    return {
      changed: reviews.length > 0,
      detail: reviews.length ? `${reviews.length} ${reviews.length === 1 ? "review" : "reviews"} removed` : "already at seed",
    }
  },
})
