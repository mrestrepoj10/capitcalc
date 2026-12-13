import { json, withSession } from "@/lib/backend"
import { applicableTags } from "@/lib/data"

export async function GET(_request: Request, { params }: RouteContext<"/api/classes/[id]/tags">) {
  const { id } = await params
  return withSession(() => {
    const tags = applicableTags(id)
    return tags ? json(tags) : json({ error: `no class ${id} in the library` }, 404)
  })
}
