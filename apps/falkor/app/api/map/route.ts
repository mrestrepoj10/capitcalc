import { json, withSession } from "@/lib/backend"
import { map } from "@/lib/data"

export function GET() {
  return withSession(() => json(map()))
}
