import { api } from "@capitcalc/backend/api"
import { errorResponse } from "@capitcalc/backend/server"

import { docs } from "@/lib/backend"

export async function GET() {
  try {
    return Response.json(await docs.backend.query(api.docs.list, {}), { headers: { "cache-control": "no-store" } })
  } catch (error) {
    return errorResponse(error)
  }
}
