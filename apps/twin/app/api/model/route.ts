import { json, withSession } from "@/lib/backend"
import { modelInfo } from "@/lib/data"

export function GET() {
  return withSession(() => json(modelInfo()))
}
