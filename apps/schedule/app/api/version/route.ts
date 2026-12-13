import { api } from "@capitcalc/backend/api"

import { read, schedule } from "@/lib/backend"

/** Changes whenever the schedule changes; open windows poll it. */
export function GET() {
  return read(async () => ({ version: await schedule.backend.query(api.schedule.version, {}) }))
}
