// The relationship index. No app reads it yet; the shell's search and the derived
// panels will, through a public surface with their own key. Until then the index is
// reachable only from the deployment's admin tools (`npx convex run backbone:forTag`).
import { v } from "convex/values"

import { internalQuery } from "./_generated/server"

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
