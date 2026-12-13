import { json, withSession } from "@/lib/backend"
import { lookupTag } from "@/lib/data"

export async function GET(_request: Request, { params }: RouteContext<"/api/tags/[tag]">) {
  const { tag } = await params
  return withSession(() => json(lookupTag(decodeURIComponent(tag).trim().slice(0, 128))))
}
