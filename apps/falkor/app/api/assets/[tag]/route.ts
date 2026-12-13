import { json, withSession } from "@/lib/backend"
import { lookup } from "@/lib/data"

export async function GET(_request: Request, ctx: RouteContext<"/api/assets/[tag]">) {
  const { tag } = await ctx.params
  return withSession(() => json(lookup(decodeURIComponent(tag).trim().slice(0, 128))))
}
