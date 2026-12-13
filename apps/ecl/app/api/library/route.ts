import { json, withSession } from "@/lib/backend"
import { getLibrary } from "@/lib/data"

export function GET() {
  return withSession(() => json(getLibrary()))
}
