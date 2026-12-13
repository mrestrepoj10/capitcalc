import { json, withSession } from "@/lib/backend"
import { getRun } from "@/lib/data"

/** The validation run: its sources and timing, every finding, and the dashboards. */
export async function GET() {
  return withSession(() => json(getRun()))
}
