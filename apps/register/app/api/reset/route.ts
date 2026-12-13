import { api } from "@capitcalc/backend/api"
import { errorResponse, isSameOrigin } from "@capitcalc/backend/server"

import { register } from "@/lib/backend"

/**
 * Back to the seed, asked by the register's own page when the workspace resets. The register's
 * server does it with its own key; running it twice changes nothing more.
 */
export async function POST() {
  if (!(await isSameOrigin())) return Response.json({ error: "same-origin only" }, { status: 403 })
  try {
    return Response.json(await register.backend.system(api.register.reset, {}), { headers: { "cache-control": "no-store" } })
  } catch (error) {
    return errorResponse(error)
  }
}
