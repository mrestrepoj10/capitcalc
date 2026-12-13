import { api } from "@capitcalc/backend/api"

import { read, schedule } from "@/lib/backend"

export function GET() {
  return read(() => schedule.backend.query(api.schedule.overview, {}))
}
