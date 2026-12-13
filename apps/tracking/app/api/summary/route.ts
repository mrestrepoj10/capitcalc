import { json, withSession } from "@/lib/backend"
import { getSummary } from "@/lib/data"

/** The tracking view: counts, the late and at-risk list, sub-systems and orders, with each feed's as-of date. */
export async function GET() {
  return withSession(() => json(getSummary()))
}
