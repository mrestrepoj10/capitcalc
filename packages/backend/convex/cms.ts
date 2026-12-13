// iPIMS CMS (completions). Touches only cms_* tables (and its own sessions). A check sheet is
// completed through its approval workflow: the engineer submits a result, an approver other
// than the submitter accepts or rejects it, and every step is a log entry. Raising a punch item
// takes effect at once. Each write keeps its sub-system's counts in step with the records.
import { v } from "convex/values"

import type { Doc } from "./_generated/dataModel"
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server"
import { authorize, fail, requireServer, serverArgs, sessionArgs } from "./access"
import { checkResult } from "./schema"

const APP = "cms"

const strip = <T extends { _creationTime: number }>({ _creationTime, ...rest }: T) => rest
const today = () => new Date(Date.now()).toISOString().slice(0, 10)

async function checksheetById(ctx: QueryCtx, itrId: string) {
  const row = await ctx.db
    .query("cms_checksheets")
    .withIndex("by_itr", (q) => q.eq("itrId", itrId))
    .first()
  return row ?? fail("not_found", `no check sheet ${itrId}`)
}

async function subsystemOf(ctx: QueryCtx, subsystem: string) {
  const row = await ctx.db
    .query("cms_subsystems")
    .withIndex("by_subsystem", (q) => q.eq("subsystem", subsystem))
    .first()
  return row ?? fail("not_found", `no sub-system ${subsystem}`)
}

async function pendingChanges(ctx: QueryCtx) {
  return ctx.db
    .query("cms_changes")
    .withIndex("by_status", (q) => q.eq("status", "pending"))
    .collect()
}

async function logOf(ctx: QueryCtx, record: string) {
  const rows = await ctx.db
    .query("cms_log")
    .withIndex("by_record", (q) => q.eq("record", record))
    .order("desc")
    .collect()
  return rows.map(strip)
}

/** Every sub-system with its stage, dates and counts; the status mapping and the certificates. */
export const overview = query({
  args: sessionArgs,
  handler: async (ctx, args) => {
    await authorize(ctx, APP, args)
    const [subsystems, statuses, certificates, pending] = await Promise.all([
      ctx.db.query("cms_subsystems").collect(),
      ctx.db.query("cms_statuses").collect(),
      ctx.db.query("cms_certificates").collect(),
      pendingChanges(ctx),
    ])
    return {
      subsystems: subsystems.map(strip).sort((a, b) => a.subsystem.localeCompare(b.subsystem)),
      statuses: statuses.map(strip).sort((a, b) => a.order - b.order),
      certificates: certificates.map(strip),
      pending: pending.length,
    }
  },
})

/** The check sheets and punch items of one tag or one sub-system, with their pending completions. */
export const records = query({
  args: { ...sessionArgs, scope: v.union(v.literal("tag"), v.literal("subsystem")), id: v.string() },
  handler: async (ctx, args) => {
    await authorize(ctx, APP, args)
    const field = args.scope === "tag" ? "by_tag" : "by_subsystem"
    const key = args.scope === "tag" ? "tag" : "subsystem"
    const [checksheets, punch, pending] = await Promise.all([
      ctx.db
        .query("cms_checksheets")
        .withIndex(field, (q) => q.eq(key, args.id))
        .collect(),
      ctx.db
        .query("cms_punch")
        .withIndex(field, (q) => q.eq(key, args.id))
        .collect(),
      pendingChanges(ctx),
    ])
    const waiting = new Map(pending.map((c) => [c.itrId, c]))
    return {
      checksheets: checksheets
        .map((c) => {
          const change = waiting.get(c.itrId)
          return { ...strip(c), pending: change ? { result: change.result, submittedBy: change.submittedBy } : null }
        })
        .sort((a, b) => a.itrId.localeCompare(b.itrId)),
      punch: punch.map(strip).sort((a, b) => a.punchId.localeCompare(b.punchId)),
    }
  },
})

export const checksheet = query({
  args: { ...sessionArgs, itrId: v.string() },
  handler: async (ctx, args) => {
    await authorize(ctx, APP, args)
    const sheet = await checksheetById(ctx, args.itrId)
    const [subsystem, log, pending] = await Promise.all([
      subsystemOf(ctx, sheet.subsystem),
      logOf(ctx, sheet.itrId),
      ctx.db
        .query("cms_changes")
        .withIndex("by_itr", (q) => q.eq("itrId", sheet.itrId).eq("status", "pending"))
        .first(),
    ])
    return { checksheet: strip(sheet), subsystem: strip(subsystem), log, pending: pending ? strip(pending) : null }
  },
})

export const punchItem = query({
  args: { ...sessionArgs, punchId: v.string() },
  handler: async (ctx, args) => {
    await authorize(ctx, APP, args)
    const punch = await ctx.db
      .query("cms_punch")
      .withIndex("by_punch", (q) => q.eq("punchId", args.punchId))
      .first()
    if (!punch) return fail("not_found", `no punch item ${args.punchId}`)
    const [subsystem, log] = await Promise.all([subsystemOf(ctx, punch.subsystem), logOf(ctx, punch.punchId)])
    return { punch: strip(punch), subsystem: strip(subsystem), log }
  },
})

/** Submit a check sheet as complete. It stays open until an approver accepts the result. */
export const submitCompletion = mutation({
  args: { ...sessionArgs, itrId: v.string(), result: checkResult, comment: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const session = await authorize(ctx, APP, args, "submit")
    const sheet = await checksheetById(ctx, args.itrId)
    if (sheet.status === "Complete") return fail("conflict", `${sheet.itrId} is already complete`)
    if (sheet.status === "Blocked") return fail("conflict", `${sheet.itrId} is blocked: ${sheet.blockedReason ?? "see its record"}`)
    const open = await ctx.db
      .query("cms_changes")
      .withIndex("by_itr", (q) => q.eq("itrId", sheet.itrId).eq("status", "pending"))
      .first()
    if (open) return fail("conflict", `${sheet.itrId} already has a completion waiting for approval`)
    const comment = args.comment?.trim().slice(0, 500) || null
    const now = Date.now()
    const changeId = await ctx.db.insert("cms_changes", {
      itrId: sheet.itrId,
      tag: sheet.tag,
      subsystem: sheet.subsystem,
      title: sheet.title,
      type: sheet.type,
      result: args.result,
      comment,
      status: "pending",
      submittedBy: session.displayName,
      submittedPersona: session.persona,
      submittedAt: now,
      decidedBy: null,
      decidedAt: null,
      decisionComment: null,
    })
    await log(ctx, { record: sheet.itrId, tag: sheet.tag, at: now, actor: session.displayName, action: "Submitted for approval", detail: `Result ${args.result}${comment ? `: ${comment}` : ""}` })
    return { changeId, status: "pending" as const }
  },
})

/** Pending completions first, then the latest decisions. Everyone who can read sees the queue. */
export const approvals = query({
  args: sessionArgs,
  handler: async (ctx, args) => {
    await authorize(ctx, APP, args)
    const pending = await pendingChanges(ctx)
    const decided = (
      await Promise.all(
        (["approved", "rejected"] as const).map((status) =>
          ctx.db
            .query("cms_changes")
            .withIndex("by_status", (q) => q.eq("status", status))
            .order("desc")
            .take(25)
        )
      )
    )
      .flat()
      .sort((a, b) => (b.decidedAt ?? 0) - (a.decidedAt ?? 0))
    const view = ({ _creationTime, submittedPersona, ...rest }: Doc<"cms_changes">) => rest
    return { pending: pending.sort((a, b) => a.submittedAt - b.submittedAt).map(view), decided: decided.map(view) }
  },
})

export const decide = mutation({
  args: {
    ...sessionArgs,
    changeId: v.id("cms_changes"),
    decision: v.union(v.literal("approve"), v.literal("reject")),
    comment: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const session = await authorize(ctx, APP, args, "approve")
    const change = (await ctx.db.get(args.changeId)) ?? fail("not_found", "no such completion")
    if (change.submittedPersona === session.persona) return fail("forbidden", "you cannot approve a completion you submitted")
    if (change.status !== "pending") return fail("conflict", `this completion was already ${change.status}`)
    const comment = args.comment?.trim().slice(0, 500) || null
    const now = Date.now()

    if (args.decision === "approve") {
      const sheet = await checksheetById(ctx, change.itrId)
      if (sheet.status !== "Open") return fail("conflict", `${sheet.itrId} is ${sheet.status.toLowerCase()} now`)
      await ctx.db.patch(sheet._id, { status: "Complete", completed: today(), result: change.result, completedBy: change.submittedBy })
      const subsystem = await subsystemOf(ctx, sheet.subsystem)
      const key = sheet.type === "A" ? "itrAComplete" : "itrBComplete"
      await ctx.db.patch(subsystem._id, { counts: { ...subsystem.counts, [key]: subsystem.counts[key] + 1 } })
    }
    const status = args.decision === "approve" ? "approved" : "rejected"
    await ctx.db.patch(change._id, { status, decidedBy: session.displayName, decidedAt: now, decisionComment: comment })
    await log(ctx, {
      record: change.itrId,
      tag: change.tag,
      at: now,
      actor: session.displayName,
      action: status === "approved" ? "Approved" : "Rejected",
      detail: `Result ${change.result} submitted by ${change.submittedBy}${comment ? `: ${comment}` : ""}`,
    })
    return { status }
  },
})

const BLOCKS = { A: "MC certificate", B: "RFSU certificate (may be carried as an exception)" } as const

/** Raise a punch item on a tag the CMS holds check sheets for. Open at once; no approval. */
export const raisePunch = mutation({
  args: { ...sessionArgs, tag: v.string(), category: v.union(v.literal("A"), v.literal("B")), description: v.string() },
  handler: async (ctx, args) => {
    const session = await authorize(ctx, APP, args, "submit")
    const description = args.description.trim()
    if (description.length < 3) return fail("invalid", "describe the punch item")
    if (description.length > 200) return fail("invalid", "at most 200 characters")
    const sheets = await ctx.db
      .query("cms_checksheets")
      .withIndex("by_tag", (q) => q.eq("tag", args.tag))
      .collect()
    const first = sheets[0] ?? fail("not_found", `the CMS holds no completion records for ${args.tag}`)
    const existing = await ctx.db
      .query("cms_punch")
      .withIndex("by_tag", (q) => q.eq("tag", args.tag))
      .collect()
    const prefix = `PL-${args.tag}-${args.category}`
    const n = Math.max(0, ...existing.filter((p) => p.punchId.startsWith(prefix)).map((p) => Number(p.punchId.slice(prefix.length)) || 0)) + 1
    const punchId = `${prefix}${n}`
    await ctx.db.insert("cms_punch", {
      punchId,
      tag: args.tag,
      subsystem: first.subsystem,
      category: args.category,
      description,
      discipline: first.discipline,
      status: "Open",
      raised: today(),
      cleared: null,
      blocks: BLOCKS[args.category],
      raisedBy: session.displayName,
    })
    const subsystem = await subsystemOf(ctx, first.subsystem)
    const key = args.category === "A" ? "punchAOpen" : "punchBOpen"
    await ctx.db.patch(subsystem._id, { counts: { ...subsystem.counts, [key]: subsystem.counts[key] + 1 } })
    await log(ctx, { record: punchId, tag: args.tag, at: Date.now(), actor: session.displayName, action: "Punch raised", detail: `Category ${args.category}: ${description}` })
    return { punchId }
  },
})

/**
 * Back to the seed, for the workspace's reset. Check sheets complete and punch items open only
 * through this app, so the seed is what is left after every approved completion is reopened and
 * every punch item raised here (the seed's carry no raisedBy) is removed, each with its sub-system
 * count; then every change and log entry goes (the seed has none). At the seed it changes nothing.
 * Only the CMS server calls it, with its key and no session.
 */
export const reset = mutation({
  args: serverArgs,
  handler: async (ctx, { key }) => {
    await requireServer(APP, key)
    const changes = await ctx.db.query("cms_changes").collect()
    const log = await ctx.db.query("cms_log").collect()
    const raised = (await ctx.db.query("cms_punch").collect()).filter((p) => p.raisedBy !== null)
    const approved = changes.filter((c) => c.status === "approved")
    for (const change of approved) {
      const sheet = await checksheetById(ctx, change.itrId)
      await ctx.db.patch(sheet._id, { status: "Open", completed: null, result: null, completedBy: null })
      const subsystem = await subsystemOf(ctx, sheet.subsystem)
      const count = sheet.type === "A" ? "itrAComplete" : "itrBComplete"
      await ctx.db.patch(subsystem._id, { counts: { ...subsystem.counts, [count]: subsystem.counts[count] - 1 } })
    }
    for (const punch of raised) {
      if (punch.status === "Open") {
        const subsystem = await subsystemOf(ctx, punch.subsystem)
        const count = punch.category === "A" ? "punchAOpen" : "punchBOpen"
        await ctx.db.patch(subsystem._id, { counts: { ...subsystem.counts, [count]: subsystem.counts[count] - 1 } })
      }
      await ctx.db.delete(punch._id)
    }
    for (const row of [...changes, ...log]) await ctx.db.delete(row._id)
    const changed = changes.length + log.length + raised.length > 0
    return {
      changed,
      detail: changed
        ? `${approved.length} completed check ${approved.length === 1 ? "sheet" : "sheets"} reopened, ${raised.length} raised punch ${raised.length === 1 ? "item" : "items"} and ${changes.length + log.length} changes and log entries removed`
        : "already at seed",
    }
  },
})

/** Changes whenever the CMS changes; the app polls it to refresh open windows. */
export const version = query({
  args: sessionArgs,
  handler: async (ctx, args) => {
    await authorize(ctx, APP, args)
    const latest = await ctx.db.query("cms_log").withIndex("by_at").order("desc").first()
    return latest ? `${latest.at}:${latest._id}` : "seed"
  },
})

async function log(ctx: MutationCtx, entry: Omit<Doc<"cms_log">, "_id" | "_creationTime">) {
  await ctx.db.insert("cms_log", entry)
}
