import { api } from "@capitcalc/backend/api"
import { errorResponse, isSameOrigin } from "@capitcalc/backend/server"

import { schedule } from "@/lib/backend"

/**
 * Back to the seed, asked by Primavera's own page when the workspace resets. Its server does it
 * with its own key; running it twice changes nothing more. Answers `{ changed, detail }`.
 */
export async function POST() {
  if (!(await isSameOrigin())) return Response.json({ error: "same-origin only" }, { status: 403 })
  try {
    return Response.json(await schedule.backend.system(api.schedule.reset, {}), { headers: { "cache-control": "no-store" } })
  } catch (error) {
    return errorResponse(error)
  }
}
