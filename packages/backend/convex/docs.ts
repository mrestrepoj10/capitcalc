// iPIMS DMS. Touches only docs_* tables (and its own sessions). Read-only for every
// persona in this demo: document control is not part of the UC0 write path.
import { v } from "convex/values"

import { query } from "./_generated/server"
import { authorize, fail, sessionArgs } from "./access"

const APP = "docs"

export const me = query({
  args: sessionArgs,
  handler: async (ctx, args) => {
    const session = await authorize(ctx, APP, args)
    return { displayName: session.displayName }
  },
})

/** The register grid, with the DMS's own tag index on each row. */
export const list = query({
  args: sessionArgs,
  handler: async (ctx, args) => {
    await authorize(ctx, APP, args)
    const previews = new Set((await ctx.db.query("docs_previews").collect()).map((p) => p.document))
    const documents = await ctx.db.query("docs_documents").collect()
    return documents.map((d) => ({
      number: d.number,
      title: d.title,
      revision: d.revision,
      docStatus: d.docStatus,
      releaseCode: d.releaseCode,
      documentType: d.documentType,
      discipline: d.discipline,
      subsystem: d.subsystem,
      revisionDate: d.revisionDate,
      tags: d.tags,
      hasPreview: previews.has(d.number),
    }))
  },
})

export const get = query({
  args: { ...sessionArgs, number: v.string() },
  handler: async (ctx, args) => {
    await authorize(ctx, APP, args)
    const doc =
      (await ctx.db
        .query("docs_documents")
        .withIndex("by_number", (q) => q.eq("number", args.number))
        .first()) ?? fail("not_found", `no document ${args.number}`)
    const preview = await ctx.db
      .query("docs_previews")
      .withIndex("by_document", (q) => q.eq("document", args.number))
      .first()
    const { _id, _creationTime, ...document } = doc
    return {
      document,
      preview: preview ? { revision: preview.revision, pages: preview.pages, fields: preview.fields } : null,
    }
  },
})

/** The preview page file a signed-in user may fetch; the app streams it. */
export const previewPage = query({
  args: { ...sessionArgs, number: v.string(), page: v.number() },
  handler: async (ctx, args) => {
    await authorize(ctx, APP, args)
    const preview = await ctx.db
      .query("docs_previews")
      .withIndex("by_document", (q) => q.eq("document", args.number))
      .first()
    const page = preview?.pages.find((p) => p.page === args.page)
    return page ? page.file : fail("not_found", "preview not generated")
  },
})
