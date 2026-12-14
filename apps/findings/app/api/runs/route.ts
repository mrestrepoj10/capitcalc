import { api } from "@capitcalc/backend/api"

import { findings, json, withWrite } from "@/lib/backend"
import { changedSince, currentSources, rerun, storedRuns } from "@/lib/data"

/**
 * Re-run the comparison on what the register and the P&ID publish now, as the declared refresh
 * says: on demand after a source change. With no source changed since the latest run, no run is
 * recorded. Who may run is the backend's decision.
 */
export async function POST() {
  return withWrite(async () => {
    const [stored, now] = await Promise.all([storedRuns(), currentSources()])
    if (!changedSince(stored, now).length) return json({ status: "unchanged", number: stored.at(-1)?.number ?? 1 })
    const run = rerun(stored, now)
    const { number } = await findings.backend.mutation(api.findings.recordRun, run)
    return json({ status: "ran", number, resolved: run.resolved.length, raised: run.raised.length })
  })
}
