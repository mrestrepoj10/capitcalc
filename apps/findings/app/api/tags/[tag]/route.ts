import { json, withSession } from "@/lib/backend"
import { tagValues } from "@/lib/data"

/** Every value the run read for a tag, each with where it came from. */
export async function GET(_request: Request, { params }: RouteContext<"/api/tags/[tag]">) {
  const { tag } = await params
  const text = decodeURIComponent(tag).trim().slice(0, 128)
  return withSession(() => {
    const values = tagValues(text)
    return values ? json(values) : json({ error: `the register has no record of ${text}` }, 404)
  })
}
