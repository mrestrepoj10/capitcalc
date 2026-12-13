// SmartPlant P&ID. Touches only pid_* tables (and its own sessions). Read-only for every
// persona: the P&ID database belongs to the engineering company (RFP 3.4 step 6).
import { v } from "convex/values"

import { query } from "./_generated/server"
import { authorize, fail, sessionArgs } from "./access"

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
    return { drawings, items }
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
