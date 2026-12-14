import { sessionView } from "@capitcalc/backend/server"

import { FindingsApp } from "@/app/findings-app"
import { latest, storedRuns } from "@/lib/data"

export default async function Page() {
  const session = await sessionView("findings")
  const initialRun = session.state === "signed-in" ? await storedRuns().then((stored) => latest(stored).view, () => null) : null
  return (
    <main className="h-svh">
      <FindingsApp shellOrigin={process.env.SHELL_ORIGIN ?? null} initialSession={session} initialRun={initialRun} />
    </main>
  )
}
