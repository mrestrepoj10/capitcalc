import { sessionView } from "@capitcalc/backend/server"

import { TrackingApp } from "@/app/tracking-app"
import { getSummary } from "@/lib/data"

export default async function Page() {
  const session = await sessionView("tracking")
  return (
    <main className="h-svh">
      <TrackingApp
        shellOrigin={process.env.SHELL_ORIGIN ?? null}
        initialSession={session}
        initialSummary={session.state === "signed-in" ? getSummary() : null}
      />
    </main>
  )
}
