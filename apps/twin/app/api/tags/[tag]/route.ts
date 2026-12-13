import { json, withSession } from "@/lib/backend"
import { lookup } from "@/lib/data"

export async function GET(_request: Request, ctx: RouteContext<"/api/tags/[tag]">) {
  const { tag } = await ctx.params
  return withSession(() => json(lookup(decodeURIComponent(tag).trim())))
}
