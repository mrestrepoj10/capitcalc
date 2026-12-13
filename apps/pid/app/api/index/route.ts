import { api } from "@capitcalc/backend/api"
import { errorResponse } from "@capitcalc/backend/server"

import { pid } from "@/lib/backend"

export async function GET() {
  try {
    return Response.json(await pid.backend.query(api.pid.index, {}), { headers: { "cache-control": "no-store" } })
  } catch (error) {
    return errorResponse(error)
  }
}
