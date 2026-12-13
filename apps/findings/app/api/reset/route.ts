import { api } from "@capitcalc/backend/api"

import { findings, json, withWrite } from "@/lib/backend"

/**
 * Back to the seed, asked by the findings panel's own page when the workspace resets. The
 * findings server does it with its own key; running it twice changes nothing more.
 */
export async function POST() {
  return withWrite(async () => json(await findings.backend.system(api.findings.reset, {})))
}
