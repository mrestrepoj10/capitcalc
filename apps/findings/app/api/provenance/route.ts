import { json, withSession } from "@/lib/backend"
import { extractionTotals, uncertainExtractions } from "@/lib/data"

/** The run's extractions: how many each method gave, and the uncertain ones, least confident first. */
export async function GET() {
  return withSession(() => json({ totals: extractionTotals(), uncertain: uncertainExtractions() }))
}
