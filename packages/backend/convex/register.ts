// iPIMS Asset Register. Touches only register_* tables (and its own sessions). A value
// changes only through its approval workflow: submit creates a pending change, the
// approver approves or rejects it, and every step is a log entry.
import { v } from "convex/values"

import type { Doc, Id } from "./_generated/dataModel"
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server"
import { authorize, fail, requireServer, serverArgs, sessionArgs } from "./access"

const APP = "register"

async function objectById(ctx: QueryCtx, objectId: string) {
  const object = await ctx.db
    .query("register_objects")
    .withIndex("by_objectId", (q) => q.eq("objectId", objectId))
    .first()
  return object ?? fail("not_found", `no object ${objectId}`)
}

async function pendingChanges(ctx: QueryCtx) {
  return ctx.db
    .query("register_changes")
    .withIndex("by_status", (q) => q.eq("status", "pending"))
    .collect()
}

export const me = query({
  args: sessionArgs,
  handler: async (ctx, args) => {
    const session = await authorize(ctx, APP, args)
    return { displayName: session.displayName, canSubmit: session.can("submit"), canApprove: session.can("approve") }
  },
})

/** The grid: one row per register record, with its attribute and approval status. */
export const list = query({
  args: sessionArgs,
  handler: async (ctx, args) => {
    await authorize(ctx, APP, args)
    const pending = new Map<string, number>()
    for (const c of await pendingChanges(ctx)) pending.set(c.objectId, (pending.get(c.objectId) ?? 0) + 1)
    const objects = await ctx.db.query("register_objects").collect()
    return objects.map((o) => {
      const required = o.attributes.filter((a) => a.required)
      return {
        objectId: o.objectId,
        tag: o.tag,
        description: o.description,
        objectType: o.objectType,
        discipline: o.discipline,
        system: o.system,
        subsystem: o.subsystem,
        equipmentClassName: o.equipmentClassName,
        modelStatus: o.modelStatus,
        requiredTotal: required.length,
        requiredFilled: required.filter((a) => a.value !== null).length,
        pending: pending.get(o.objectId) ?? 0,
        documents: o.documents.map((d) => d.number),
      }
    })
  },
})

export const get = query({
  args: { ...sessionArgs, objectId: v.string() },
  handler: async (ctx, args) => {
    await authorize(ctx, APP, args)
    const object = await objectById(ctx, args.objectId)
    const [activities, log, changes] = await Promise.all([
      ctx.db
        .query("register_activities")
        .withIndex("by_tag", (q) => q.eq("tag", object.tag))
        .collect(),
      ctx.db
        .query("register_log")
        .withIndex("by_object", (q) => q.eq("objectId", object.objectId))
        .order("desc")
        .collect(),
      ctx.db
        .query("register_changes")
        .withIndex("by_object", (q) => q.eq("objectId", object.objectId))
        .collect(),
    ])
    const strip = <T extends { _id: unknown; _creationTime: number }>({ _creationTime, ...rest }: T) => rest
    return {
      object: strip(object),
      activities: activities.map(strip),
      log: log.map(strip),
      pending: changes.filter((c) => c.status === "pending").map(strip),
    }
  },
})

/** Parse a typed-in value for an attribute: numeric where the attribute has a unit or a number. */
function parseValue(attribute: Doc<"register_objects">["attributes"][number], raw: string): number | string {
  const text = raw.trim()
  if (!text) return fail("invalid", "enter a value")
  if (attribute.unit !== null || typeof attribute.value === "number") {
    const n = Number(text.replace(",", "."))
    if (!Number.isFinite(n)) return fail("invalid", `${attribute.label} takes a number${attribute.unit ? ` in ${attribute.unit}` : ""}`)
    return n
  }
  if (text.length > 200) return fail("invalid", "at most 200 characters")
  return text
}

export const submitChange = mutation({
  args: { ...sessionArgs, objectId: v.string(), attribute: v.string(), value: v.string() },
  handler: async (ctx, args) => {
    const session = await authorize(ctx, APP, args, "submit")
    const object = await objectById(ctx, args.objectId)
    const attribute = object.attributes.find((a) => a.key === args.attribute) ?? fail("not_found", `no attribute ${args.attribute}`)
    const newValue = parseValue(attribute, args.value)
    if (newValue === attribute.value) return fail("invalid", "the value is unchanged")
    const open = await ctx.db
      .query("register_changes")
      .withIndex("by_object", (q) => q.eq("objectId", object.objectId).eq("attribute", attribute.key).eq("status", "pending"))
      .first()
    if (open) return fail("conflict", `${attribute.label} already has a change waiting for approval`)

    const now = Date.now()
    const change = {
      objectId: object.objectId,
      tag: object.tag,
      attribute: attribute.key,
      label: attribute.label,
      unit: attribute.unit,
      oldValue: attribute.value,
      newValue,
    }
    const changeId = await ctx.db.insert("register_changes", {
      ...change,
      status: "pending",
      submittedBy: session.displayName,
      submittedAt: now,
      decidedBy: null,
      decidedAt: null,
      comment: null,
    })
    await log(ctx, { ...change, at: now, actor: session.displayName, action: "Submitted for approval", changeId, comment: null })
    return { changeId, status: "pending" as const }
  },
})

/** Pending changes first, then the latest decisions. Everyone who can read sees the queue. */
export const approvals = query({
  args: sessionArgs,
  handler: async (ctx, args) => {
    await authorize(ctx, APP, args)
    const pending = await pendingChanges(ctx)
    const decided = (
      await Promise.all(
        (["approved", "rejected"] as const).map((status) =>
          ctx.db
            .query("register_changes")
            .withIndex("by_status", (q) => q.eq("status", status))
            .order("desc")
            .take(25)
        )
      )
    )
      .flat()
      .sort((a, b) => (b.decidedAt ?? 0) - (a.decidedAt ?? 0))
    return { pending: pending.sort((a, b) => a.submittedAt - b.submittedAt), decided }
  },
})

export const decide = mutation({
  args: {
    ...sessionArgs,
    changeId: v.id("register_changes"),
    decision: v.union(v.literal("approve"), v.literal("reject")),
    comment: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const session = await authorize(ctx, APP, args, "approve")
    const change = (await ctx.db.get(args.changeId)) ?? fail("not_found", "no such change")
    if (change.status !== "pending") return fail("conflict", `this change was already ${change.status}`)
    const comment = args.comment?.trim().slice(0, 500) || null
    const now = Date.now()

    if (args.decision === "approve") {
      const object = await objectById(ctx, change.objectId)
      const current = object.attributes.find((a) => a.key === change.attribute)
      if (!current) return fail("not_found", `no attribute ${change.attribute}`)
      if (current.value !== change.oldValue) return fail("conflict", `${change.label} changed since this was submitted`)
      await ctx.db.patch(object._id, {
        attributes: object.attributes.map((a) => (a.key === change.attribute ? { ...a, value: change.newValue } : a)),
      })
    }
    const status = args.decision === "approve" ? "approved" : "rejected"
    await ctx.db.patch(change._id, { status, decidedBy: session.displayName, decidedAt: now, comment })
    await log(ctx, {
      objectId: change.objectId,
      tag: change.tag,
      attribute: change.attribute,
      label: change.label,
      unit: change.unit,
      oldValue: change.oldValue,
      newValue: change.newValue,
      at: now,
      actor: session.displayName,
      action: status === "approved" ? "Approved" : "Rejected",
      changeId: change._id,
      comment,
    })
    return { status }
  },
})

/**
 * Back to the seed, for the workspace's reset. Values change only through approvals, so the
 * seed is what is left after every approved change is undone, newest first; then every change
 * and log entry goes (the seed has none). At the seed it finds nothing and changes nothing.
 * Only the register's own server calls it; no session, so a signed-out register still resets.
 */
export const reset = mutation({
  args: serverArgs,
  handler: async (ctx, { key }) => {
    await requireServer(APP, key)
    const changes = await ctx.db.query("register_changes").collect()
    const log = await ctx.db.query("register_log").collect()
    const approved = changes.filter((c) => c.status === "approved").sort((a, b) => (b.decidedAt ?? 0) - (a.decidedAt ?? 0))
    for (const change of approved) {
      const object = await objectById(ctx, change.objectId)
      await ctx.db.patch(object._id, {
        attributes: object.attributes.map((a) => (a.key === change.attribute ? { ...a, value: change.oldValue } : a)),
      })
    }
    for (const row of [...changes, ...log]) await ctx.db.delete(row._id)
    const changed = changes.length + log.length > 0
    return {
      changed,
      detail: changed
        ? `${approved.length} approved ${approved.length === 1 ? "value" : "values"} restored, ${changes.length} ${changes.length === 1 ? "change" : "changes"} and ${log.length} log ${log.length === 1 ? "entry" : "entries"} removed`
        : "already at seed",
    }
  },
})

/**
 * What the register publishes to the validation run (apps/findings): the current value of every
 * attribute an approved change touched, how many approvals that is, and the latest. Only the
 * findings server calls it, with its own key; it reads nothing else of the register.
 */
export const sourceExport = query({
  args: serverArgs,
  handler: async (ctx, { key }) => {
    await requireServer("findings", key)
    const approved = (
      await ctx.db
        .query("register_changes")
        .withIndex("by_status", (q) => q.eq("status", "approved"))
        .collect()
    ).sort((a, b) => (a.decidedAt ?? 0) - (b.decidedAt ?? 0))
    const touched = new Map(approved.map((c) => [`${c.objectId}/${c.attribute}`, c]))
    const values = []
    for (const c of touched.values()) {
      const object = await objectById(ctx, c.objectId)
      const value = object.attributes.find((a) => a.key === c.attribute)?.value
      if (value !== undefined) values.push({ objectId: c.objectId, key: c.attribute, value })
    }
    return { approved: approved.length, latestAt: approved.at(-1)?.decidedAt ?? null, values }
  },
})

/** Changes whenever the register changes; the app polls it to refresh open windows. */
export const version = query({
  args: sessionArgs,
  handler: async (ctx, args) => {
    await authorize(ctx, APP, args)
    const latest = await ctx.db.query("register_log").withIndex("by_at").order("desc").first()
    return latest ? `${latest.at}:${latest._id}` : "seed"
  },
})

async function log(
  ctx: MutationCtx,
  entry: Omit<Doc<"register_log">, "_id" | "_creationTime"> & { changeId: Id<"register_changes"> }
) {
  await ctx.db.insert("register_log", entry)
}
