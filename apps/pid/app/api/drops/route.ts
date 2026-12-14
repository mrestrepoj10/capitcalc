import { api } from "@capitcalc/backend/api"
import { errorResponse, isSameOrigin } from "@capitcalc/backend/server"

import { pid } from "@/lib/backend"

const noStore = { "cache-control": "no-store" }

/** The engineering company's data drops, staged and applied. */
export async function GET() {
  try {
    return Response.json(await pid.backend.query(api.pid.dropList, {}), { headers: noStore })
  } catch (error) {
    return errorResponse(error)
  }
}

/**
 * Apply a staged drop: the presenter's demo event that stands in for the engineering company
 * delivering its correction (RFP 3.4 step 7). The values come from the drop on the server.
 */
export async function POST(request: Request) {
  if (!(await isSameOrigin())) return Response.json({ error: "same-origin only" }, { status: 403 })
  const body = (await request.json().catch(() => null)) as { drop?: unknown } | null
  if (typeof body?.drop !== "number") return Response.json({ error: "name the drop" }, { status: 400 })
  try {
    return Response.json(await pid.backend.mutation(api.pid.applyDrop, { drop: body.drop }), { headers: noStore })
  } catch (error) {
    return errorResponse(error)
  }
}
