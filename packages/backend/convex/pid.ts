// SmartPlant P&ID. Touches only pid_* tables (and its own sessions). Read-only for every
// persona: the P&ID database belongs to the engineering company (RFP 3.4 step 6). Its values
// change only when one of the owner's data drops is applied (pid_drops).
import { v } from "convex/values"

import type { QueryCtx } from "./_generated/server"
import { mutation, query } from "./_generated/server"
import { authorize, fail, requireServer, serverArgs, sessionArgs } from "./access"

const APP = "pid"

/**
 * What the viewer needs to answer a selection at once: the drawing list and, for every
 * item in the tag list, its plant tag, native tag and drawing.
 */
export const index = query({
  args: sessionArgs,
  handler: async (ctx, args) => {
    await authorize(ctx, APP, args)
    const drawings = (await ctx.db.query("pid_drawings").collect()).map((d) => ({
      number: d.number,
      title: d.title,
      revision: d.revision,
      status: d.status,
      discipline: d.discipline,
      area: d.area,
      subsystem: d.subsystem,
      items: d.items,
      generated: d.sheet !== null,
    }))
    const items = (await ctx.db.query("pid_items").collect()).map((i) => ({ tag: i.tag, pidTag: i.pidTag, drawing: i.drawing }))
    return { drawings, items, drops: await drops(ctx) }
  },
})

/** One drawing: its sheet and hotspots when generated, and every item on it with its values. */
export const drawing = query({
  args: { ...sessionArgs, number: v.string() },
  handler: async (ctx, args) => {
    await authorize(ctx, APP, args)
    const row =
      (await ctx.db
        .query("pid_drawings")
        .withIndex("by_number", (q) => q.eq("number", args.number))
        .first()) ?? fail("not_found", `no drawing ${args.number}`)
    const items = await ctx.db
      .query("pid_items")
      .withIndex("by_drawing", (q) => q.eq("drawing", args.number))
      .collect()
    const { _id, _creationTime, ...drawing } = row
    return { drawing, items: items.map(({ _id, _creationTime, ...item }) => item) }
  },
})

/** The sheet file a signed-in user may fetch; the app streams it. */
export const sheetFile = query({
  args: { ...sessionArgs, number: v.string() },
  handler: async (ctx, args) => {
    await authorize(ctx, APP, args)
    const row = await ctx.db
      .query("pid_drawings")
      .withIndex("by_number", (q) => q.eq("number", args.number))
      .first()
    return row?.sheet?.file ?? fail("not_found", "drawing not generated")
  },
})

/** Every data drop after the seed's export, staged or applied, oldest first. */
async function drops(ctx: QueryCtx) {
  const rows = await ctx.db.query("pid_drops").withIndex("by_drop").collect()
  return rows.map(({ _id, _creationTime, ...drop }) => drop)
}

/** The data drops alone, for the viewer to notice one applied or undone in another window. */
export const dropList = query({
  args: sessionArgs,
  handler: async (ctx, args) => {
    await authorize(ctx, APP, args)
    return drops(ctx)
  },
})

/**
 * Apply a staged drop: the engineering company's correction arriving in the P&ID database. A demo
 * event the presenter plays in any signed-in session; it is no edit by that persona, whose rights
 * stay read-only, and the drop carries its own values. Applying an applied drop changes nothing.
 */
export const applyDrop = mutation({
  args: { ...sessionArgs, drop: v.number() },
  handler: async (ctx, args) => {
    await authorize(ctx, APP, args)
    const row =
      (await ctx.db
        .query("pid_drops")
        .withIndex("by_drop", (q) => q.eq("drop", args.drop))
        .first()) ?? fail("not_found", `no drop ${args.drop}`)
    if (row.status === "applied") return { changed: false, appliedAt: row.appliedAt }
    for (const change of row.changes) {
      const item =
        (await ctx.db
          .query("pid_items")
          .withIndex("by_tag", (q) => q.eq("tag", change.tag))
          .first()) ?? fail("not_found", `no P&ID item ${change.tag}`)
      const current = item.data.find((d) => d.key === change.key) ?? fail("not_found", `${change.tag} holds no ${change.label}`)
      if (current.value !== change.from) return fail("conflict", `${change.tag} ${change.label} is no longer ${change.from}`)
      await ctx.db.patch(item._id, { data: item.data.map((d) => (d.key === change.key ? { ...d, value: change.to } : d)) })
    }
    const appliedAt = Date.now()
    await ctx.db.patch(row._id, { status: "applied", appliedAt })
    return { changed: true, appliedAt }
  },
})

/**
 * What the P&ID database publishes to the validation run (apps/findings): the current value of
 * every attribute a drop changed, and the latest drop. Only the findings server calls it, with
 * its own key; it reads nothing else of the P&ID.
 */
export const sourceExport = query({
  args: serverArgs,
  handler: async (ctx, { key }) => {
    await requireServer("findings", key)
    const applied = (await drops(ctx)).filter((d) => d.status === "applied")
    const values = []
    for (const change of applied.flatMap((d) => d.changes)) {
      const item = await ctx.db
        .query("pid_items")
        .withIndex("by_tag", (q) => q.eq("tag", change.tag))
        .first()
      const value = item?.data.find((d) => d.key === change.key)?.value
      if (value !== undefined) values.push({ tag: change.tag, key: change.key, value })
    }
    const latest = applied.at(-1) ?? null
    return { drop: latest?.drop ?? null, appliedAt: latest?.appliedAt ?? null, values }
  },
})

/**
 * Back to the seed, for the workspace's reset: every applied drop is undone, newest first, and
 * staged again. At the seed it finds nothing and changes nothing. Only the P&ID's own server
 * calls it, with its key and no session.
 */
export const reset = mutation({
  args: serverArgs,
  handler: async (ctx, { key }) => {
    await requireServer(APP, key)
    const applied = (await ctx.db.query("pid_drops").collect()).filter((d) => d.status === "applied").sort((a, b) => b.drop - a.drop)
    for (const row of applied) {
      for (const change of row.changes) {
        const item = await ctx.db
          .query("pid_items")
          .withIndex("by_tag", (q) => q.eq("tag", change.tag))
          .first()
        if (item) await ctx.db.patch(item._id, { data: item.data.map((d) => (d.key === change.key ? { ...d, value: change.from } : d)) })
      }
      await ctx.db.patch(row._id, { status: "staged", appliedAt: null })
    }
    return {
      changed: applied.length > 0,
      detail: applied.length ? `${applied.map((d) => `drop ${d.drop}`).join(", ")} undone` : "already at seed",
    }
  },
})
