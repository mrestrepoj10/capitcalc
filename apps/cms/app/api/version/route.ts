import { api } from "@capitcalc/backend/api"
import { errorResponse } from "@capitcalc/backend/server"

import { cms } from "@/lib/backend"

export async function GET() {
  try {
    return Response.json({ version: await cms.backend.query(api.cms.version, {}) }, { headers: { "cache-control": "no-store" } })
  } catch (error) {
    return errorResponse(error)
  }
}
