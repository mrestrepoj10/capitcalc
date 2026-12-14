import { json, withSession } from "@/lib/backend"
import { latest, storedRuns } from "@/lib/data"

/** The latest validation run: its sources and timing, every finding, the dashboards, and the log of every run. */
export async function GET() {
  return withSession(async () => json(latest(await storedRuns()).view))
}
