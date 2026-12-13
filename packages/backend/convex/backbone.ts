// The relationship index. The shell's tag command bar reads aliases and sub-systems through
// `searchIndex`, with the shell's own server key; the rest is reachable only from the
// deployment's admin tools (`npx convex run backbone:forTag`).
import { v } from "convex/values"

import { internalQuery, query } from "./_generated/server"
import { requireServer, serverArgs } from "./access"

export const forTag = internalQuery({
  args: { tag: v.string() },
  handler: async (ctx, { tag }) => {
    const [entry, links] = await Promise.all([
      ctx.db
        .query("backbone_tags")
        .withIndex("by_tag", (q) => q.eq("tag", tag))
        .first(),
      ctx.db
        .query("backbone_links")
        .withIndex("by_tag", (q) => q.eq("tag", tag))
        .collect(),
    ])
    const aliasHits = await ctx.db
      .query("backbone_links")
      .withIndex("by_target", (q) => q.eq("target", tag).eq("relation", "alias"))
      .collect()
    const strip = <T extends { _id: unknown; _creationTime: number }>({ _id, _creationTime, ...rest }: T) => rest
    return {
      tag,
      result: entry?.result ?? "unmatched",
      links: links.map(strip),
      /** When the text is an alias rather than a tag: every tag it may mean. */
      aliasOf: aliasHits.map(strip),
    }
  },
})

/**
 * What the tag command bar resolves against: every tag with its sub-system, and every alias
 * with its provenance. Rows are tuples to keep the payload small (about 10k rows).
 */
export const searchIndex = query({
  args: serverArgs,
  handler: async (ctx, { key }) => {
    await requireServer("shell", key)
    const [tags, links] = await Promise.all([ctx.db.query("backbone_tags").collect(), ctx.db.query("backbone_links").collect()])
    const subsystem = new Map<string, string>()
    const aliases: Array<[alias: string, tag: string, type: string, provenance: string, confidence: number, source: string, method: string | null, status: string]> = []
    for (const l of links) {
      if (l.relation === "subsystem") subsystem.set(l.tag, l.target)
      else if (l.relation === "alias") aliases.push([l.target, l.tag, l.aliasType ?? "alias", l.provenance, l.confidence, l.source, l.method, l.status])
    }
    return {
      tags: tags.map((t): [tag: string, subsystem: string | null, result: string] => [t.tag, subsystem.get(t.tag) ?? null, t.result]),
      aliases,
    }
  },
})
