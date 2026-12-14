import { json, withSession } from "@/lib/backend"
import { extractionTotals, latest, storedRuns, uncertainExtractions } from "@/lib/data"

/** The latest run's extractions: how many each method gave, and the uncertain ones, least confident first. */
export async function GET() {
  return withSession(async () => {
    const { tags } = latest(await storedRuns())
    return json({ totals: extractionTotals(tags), uncertain: uncertainExtractions(tags) })
  })
}
