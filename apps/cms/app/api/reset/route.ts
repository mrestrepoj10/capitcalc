import { api } from "@capitcalc/backend/api"
import { errorResponse, isSameOrigin } from "@capitcalc/backend/server"

import { cms } from "@/lib/backend"

/**
 * Back to the seed, asked by the CMS's own page when the workspace resets. The CMS's server does
 * it with its own key; running it twice changes nothing more.
 */
export async function POST() {
  if (!(await isSameOrigin())) return Response.json({ error: "same-origin only" }, { status: 403 })
  try {
    return Response.json(await cms.backend.system(api.cms.reset, {}), { headers: { "cache-control": "no-store" } })
  } catch (error) {
    return errorResponse(error)
  }
}
