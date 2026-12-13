import { json, withSession } from "@/lib/backend"
import { overlayData } from "@/lib/data"

export async function GET(_request: Request, { params }: RouteContext<"/api/overlays/[id]">) {
  const { id } = await params
  return withSession(() => {
    const data = overlayData(id)
    return data ? json(data) : json({ error: `no overlay ${id}` }, { status: 404 })
  })
}
