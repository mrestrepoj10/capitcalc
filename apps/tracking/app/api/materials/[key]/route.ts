import { json, withSession } from "@/lib/backend"
import { materialDetail } from "@/lib/data"

/** One material, by material id or tag, with every record its statuses rest on. */
export async function GET(
  _request: Request,
  { params }: RouteContext<"/api/materials/[key]">
) {
  const { key } = await params
  const text = decodeURIComponent(key).trim().slice(0, 128)
  return withSession(() => {
    const detail = materialDetail(text)
    return detail
      ? json(detail)
      : json(
          { error: `no material record for ${text} in the procurement feed` },
          404
        )
  })
}
