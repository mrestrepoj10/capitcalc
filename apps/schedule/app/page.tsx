import { api } from "@capitcalc/backend/api"
import { sessionView } from "@capitcalc/backend/server"

import { ScheduleApp } from "@/app/schedule-app"
import { schedule } from "@/lib/backend"

export default async function Page() {
  const session = await sessionView("schedule")
  const overview = session.state === "signed-in" ? await schedule.backend.query(api.schedule.overview, {}) : null
  return (
    <main className="h-svh">
      <ScheduleApp shellOrigin={process.env.SHELL_ORIGIN ?? null} initialSession={session} initialOverview={overview} />
    </main>
  )
}
