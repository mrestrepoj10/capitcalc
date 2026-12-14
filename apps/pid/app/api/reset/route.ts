import { api } from "@capitcalc/backend/api"
import { errorResponse, isSameOrigin } from "@capitcalc/backend/server"

import { pid } from "@/lib/backend"

/**
 * Back to the seed, asked by the P&ID's own page when the workspace resets: every applied data
 * drop is undone. The P&ID server does it with its own key; running it twice changes nothing more.
 */
export async function POST() {
  if (!(await isSameOrigin())) return Response.json({ error: "same-origin only" }, { status: 403 })
  try {
    return Response.json(await pid.backend.system(api.pid.reset, {}), { headers: { "cache-control": "no-store" } })
  } catch (error) {
    return errorResponse(error)
  }
}
