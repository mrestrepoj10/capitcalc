import { api } from "@capitcalc/backend/api"
import { errorResponse } from "@capitcalc/backend/server"

import { register } from "@/lib/backend"

export async function GET() {
  try {
    return Response.json({ version: await register.backend.query(api.register.version, {}) }, { headers: { "cache-control": "no-store" } })
  } catch (error) {
    return errorResponse(error)
  }
}
