import { api } from "@capitcalc/backend/api"

import { tracking, json, withWrite } from "@/lib/backend"

/**
 * Back to the seed, asked by the tracking panel's own page when the workspace resets. The
 * tracking server does it with its own key; running it twice changes nothing more.
 */
export async function POST() {
  return withWrite(async () =>
    json(await tracking.backend.system(api.tracking.reset, {}))
  )
}
