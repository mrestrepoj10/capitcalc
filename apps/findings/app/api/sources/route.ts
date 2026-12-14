import { json, withSession } from "@/lib/backend"
import { changedSince, currentSources, storedRuns } from "@/lib/data"

/** Which sources changed since the latest run read them, so the panel can offer the re-run the refresh approach declares. */
export async function GET() {
  return withSession(async () => {
    const [stored, now] = await Promise.all([storedRuns(), currentSources()])
    return json({ run: stored.at(-1)?.number ?? 1, changed: changedSince(stored, now) })
  })
}
